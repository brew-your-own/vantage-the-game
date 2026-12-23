import type { Intent } from '../core/actions';
import type { GameStatus } from '../core/world';
import type { Screen } from '../game/flow';
import type { GameAction } from './keymap';

/** Everything a key press depends on, read when it happens. */
export interface KeyState {
  /** The key as the browser names it (KeyboardEvent.key), and the game action it is bound to. */
  key: string;
  action: GameAction | null;
  /** Held down (a repeat), or typed into a text field. */
  repeat: boolean;
  inInput: boolean;
  screen: Screen;
  /** The menu waits for a key to bind. */
  rebinding: boolean;
  makerOpen: boolean;
  /** The dev music panel exists (dev builds). */
  musicPanel: boolean;
  /** The Keeper's lines, the level browser, the stats screen or the release notes are open. */
  panelOpen: boolean;
  menuOpen: boolean;
  /** The level on screen, when screen is 'level'. */
  status: GameStatus;
  /** The end screen of a finished level is up (its keys wait for it). */
  endShown: boolean;
  paused: boolean;
  mode: 'first-person' | 'orbit';
  /** The tile aimed at, if any. */
  target: number | null;
  tutorial: boolean;
  /** Campaign index of the level on screen, or -1 (the tutorial, a free level). */
  campaignIndex: number;
  campaignLength: number;
  levelsPerTier: number;
}

/** What a key press does. The game carries it out (main.ts). */
export type Command =
  | { type: 'none' }
  /** The menu takes the key as the new binding. */
  | { type: 'rebind' }
  | { type: 'closeMaker' }
  | { type: 'endFlyover' }
  | { type: 'toggleMusicPanel' }
  | { type: 'closePanel' }
  | { type: 'skipIntro' }
  | { type: 'openMenu' }
  | { type: 'closeMenu' }
  | { type: 'toTitle' }
  | { type: 'toggleMute' }
  | { type: 'toggleMusic' }
  /** Won: fly over the next tier, then play campaign level `index`. */
  | { type: 'tierFlyover'; index: number }
  /** Won: the next campaign level (level 1 after the tutorial, a random one after the last or a free level). */
  | { type: 'nextLevel' }
  | { type: 'replay' }
  | { type: 'levelMaker' }
  | { type: 'pause'; on: boolean }
  | { type: 'newLevel' }
  | { type: 'toggleYourView' }
  | { type: 'toggleKeeperSight' }
  | { type: 'toggleOrbit' }
  /** While an attempt plays back: play or pause, jump `seconds`, a step faster or slower, the camera following. */
  | { type: 'playbackToggle' }
  | { type: 'playbackJump'; seconds: number }
  | { type: 'playbackSpeed'; by: 1 | -1 }
  | { type: 'playbackFollow' }
  | { type: 'closePlayback' }
  /** On the end screen: watch the attempt that just ended. */
  | { type: 'watchAttempt' }
  | { type: 'act'; intent: Intent };

const NONE: Command = { type: 'none' };

/**
 * Where a key goes: the first thing that takes it, in this order. A key being rebound, the
 * level maker, the flyover, the dev music panel, an open panel, the menu, a playback, then the level
 * (by whether it is won, lost, paused or playing).
 */
export function routeKey(s: KeyState): Command {
  if (s.rebinding) return { type: 'rebind' };
  if (s.makerOpen) return s.key === 'Escape' ? { type: 'closeMaker' } : NONE;
  if (s.screen === 'flyover') return ['Enter', 'Escape', ' '].includes(s.key) ? { type: 'endFlyover' } : NONE;
  if (s.repeat || s.inInput) return NONE;
  const key = s.key.toLowerCase();
  if (s.musicPanel && s.action === 'musicPanel') return { type: 'toggleMusicPanel' };
  if (s.panelOpen) return key === 'escape' ? { type: 'closePanel' } : NONE;
  if (s.menuOpen) {
    // The title screen has no game behind its menu to go back to: a key only skips the opening.
    if (s.screen === 'title') return { type: 'skipIntro' };
    return key === 'm' || key === 'escape' ? { type: 'closeMenu' } : NONE;
  }
  if (s.screen === 'playback') return playbackKey(s, key);
  if (s.screen !== 'level') return NONE;
  return levelKey(s, key);
}

/** Seconds the jump keys move a playback by. */
const JUMP = 5;

/** While an attempt plays back: its own keys first, then the views and sound on the player's keys. */
function playbackKey(s: KeyState, key: string): Command {
  switch (key) {
    case ' ':
      return { type: 'playbackToggle' };
    case 'escape':
    case 'm':
      return { type: 'closePlayback' };
    case ',':
      return { type: 'playbackJump', seconds: -JUMP };
    case '.':
      return { type: 'playbackJump', seconds: JUMP };
    case '+':
    case '=':
      return { type: 'playbackSpeed', by: 1 };
    case '-':
      return { type: 'playbackSpeed', by: -1 };
    case 'c':
      return { type: 'playbackFollow' };
  }
  switch (s.action) {
    case 'pause':
      return { type: 'playbackToggle' };
    case 'yourView':
      return { type: 'toggleYourView' };
    case 'keeperSight':
      return { type: 'toggleKeeperSight' };
    case 'orbit':
      return { type: 'toggleOrbit' };
    case 'mute':
      return { type: 'toggleMute' };
    case 'music':
      return { type: 'toggleMusic' };
  }
  return NONE;
}

function levelKey(s: KeyState, key: string): Command {
  if (s.action === 'mute') return { type: 'toggleMute' };
  if (s.action === 'music') return { type: 'toggleMusic' };
  // Until the end screen is up, a finished level takes no other key: a second press of the
  // key that took the summit (R) would replay the level before its win showed.
  if (s.status !== 'playing' && !s.endShown) return NONE;
  // A finished level has no game to go back to: M leads to the title screen instead of the menu.
  if (key === 'm') return s.status === 'playing' ? { type: 'openMenu' } : { type: 'toTitle' };
  // The tutorial isn't recorded.
  if (s.status !== 'playing' && key === 'p' && !s.tutorial) return { type: 'watchAttempt' };
  if (s.status === 'won') return wonKey(s, key);
  if (s.status === 'lost') return key === 'enter' ? { type: 'replay' } : NONE;
  if (s.paused) return s.action === 'pause' ? { type: 'pause', on: false } : NONE;
  switch (s.action) {
    case 'pause':
      return { type: 'pause', on: true };
    case 'newLevel':
      return { type: 'newLevel' };
    case 'yourView':
      return { type: 'toggleYourView' };
    case 'keeperSight':
      return { type: 'toggleKeeperSight' };
    case 'orbit':
      return { type: 'toggleOrbit' };
  }
  if (s.mode !== 'first-person') return NONE;
  if (s.action === 'scatter') return { type: 'act', intent: { type: 'scatter' } };
  if (s.target === null) return NONE;
  const cell = s.target;
  switch (s.action) {
    case 'harvest':
      return { type: 'act', intent: { type: 'harvest', cell } };
    case 'shard':
    case 'husk':
    case 'seed':
      return { type: 'act', intent: { type: 'place', cell, kind: s.action } };
    case 'feed':
      return { type: 'act', intent: { type: 'feed', cell } };
    case 'transfer':
      return { type: 'act', intent: { type: 'transfer', cell } };
  }
  return NONE;
}

/** On the win screen: the next level (or the next tier's flyover first), replay, or (free levels) the level maker. */
function wonKey(s: KeyState, key: string): Command {
  const i = s.campaignIndex;
  const free = !s.tutorial && i < 0;
  // The last level of a tier: fly over the next tier's first level first.
  const stepUp = i >= 0 && (i + 1) % s.levelsPerTier === 0 && i + 1 < s.campaignLength;
  if (key === 'enter' && stepUp) return { type: 'tierFlyover', index: i + 1 };
  if (key === 'enter') return { type: 'nextLevel' };
  if (key === 'r') return { type: 'replay' };
  if (key === 'l' && free) return { type: 'levelMaker' };
  return NONE;
}
