import { type KeyMap, parseKeyMap } from '../input/keymap';
import { RESOLUTIONS, type Resolution } from '../render/resolution';

/** Player settings, kept in this browser. Storage may be unavailable: defaults then apply. */
const KEY = 'vantage.settings.v1';

/**
 * Version of the default key map. 2 (v1.7.1): scatter moved from X to T. A key map saved
 * before keeps everything the player chose, but an X for scatter (the old default) becomes T.
 */
const KEYS_VERSION = 2;

/** A stored key map, brought up to KEYS_VERSION. */
export function migrateKeys(keys: unknown, version: unknown): unknown {
  if (version === KEYS_VERSION || !keys || typeof keys !== 'object') return keys;
  const { scatter, ...rest } = keys as Record<string, unknown>;
  return scatter === 'x' ? rest : keys;
}

export interface Settings {
  keys: KeyMap;
  /** KEYS_VERSION the key map was saved with. */
  keysVersion: number;
  muted: boolean;
  music: boolean;
  /** The Keeper's spoken taunts. */
  voice: boolean;
  /** Blue / orange instead of green / red, and a striped Keeper's-sight overlay. */
  colorBlind: boolean;
  /** No pulsing, bobbing or swaying. Defaults to the system's reduced-motion setting. */
  reducedMotion: boolean;
  /** Scale of all on-screen text. */
  textSize: number;
  /** Glow and mist (bloom, haze, valley mist). Off is lighter on slow machines. */
  effects: boolean;
  /** How many of the screen's pixels to draw: auto (fewer while frames run slow), or a fixed share. */
  resolution: Resolution;
}

/** Text sizes the menu cycles through. */
export const TEXT_SIZES = [1, 1.25, 1.5];

function systemReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const s = window.localStorage.getItem(KEY);
    const parsed: unknown = s ? JSON.parse(s) : {};
    if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
  } catch {
    // ignore
  }
  return {
    keys: parseKeyMap(migrateKeys(raw.keys, raw.keysVersion)),
    keysVersion: KEYS_VERSION,
    muted: raw.muted === true,
    music: raw.music !== false,
    voice: raw.voice !== false,
    colorBlind: raw.colorBlind === true,
    reducedMotion: typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : systemReducedMotion(),
    textSize: TEXT_SIZES.includes(raw.textSize as number) ? (raw.textSize as number) : 1,
    effects: raw.effects !== false,
    resolution: RESOLUTIONS.includes(raw.resolution as Resolution) ? (raw.resolution as Resolution) : 'auto',
  };
}

export function saveSettings(s: Settings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Settings last for this visit only.
  }
}
