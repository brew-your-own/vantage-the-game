import { KEEPER_SUMMIT } from './level';
import { hashString } from './rng';
import { DEFAULT_TERRAIN, type GeneratedTerrain, generateTerrain } from './terrain';
import type { WorldOptions } from './world';

/**
 * Level codes. A code is a seed, optionally followed by dials that shape the level the seed
 * grows: `372120` or `372120-e3h2k1s4`. Each dial is a letter and one digit; a dial left out
 * is rolled from the seed (h, r, p) or takes its usual value (the others), so bare codes build
 * exactly the levels they always did.
 *
 * Each level has one spelling, its canonical code: dials in alphabetical order, and none at
 * the value it would have anyway. Stars and links use it.
 */

export type DialKey = 'c' | 'e' | 'h' | 'k' | 'l' | 'p' | 'r' | 's' | 't';

export interface Dial {
  key: DialKey;
  name: string;
  min: number;
  max: number;
  /** Value when the dial is left out; null when it comes from the seed (or, for s, the code's own tier). */
  usual: number | null;
  /** What the lowest and highest values give. */
  low: string;
  high: string;
}

/** Palettes and tiers the p and s dials choose from (render/palettes.ts, levels.ts; checked by tests). */
export const PALETTE_COUNT = 8;
export const TIER_COUNT = 5;

/** Each dial, by its letter (so every letter has one). */
const DIAL_INFO: { readonly [K in DialKey]: Dial & { key: K } } = {
  c: { key: 'c', name: 'cliffs', min: 1, max: 4, usual: DEFAULT_TERRAIN.maxStep, low: 'soft slopes', high: 'sheer cliffs' },
  e: { key: 'e', name: 'island edge', min: 0, max: 4, usual: 2, low: 'a rim of hills', high: 'low shores' },
  h: { key: 'h', name: 'hill size', min: 0, max: 9, usual: null, low: 'broad massifs', high: 'many small hills' },
  k: {
    key: 'k',
    name: 'Keeper height',
    min: 0,
    max: KEEPER_SUMMIT,
    usual: KEEPER_SUMMIT,
    low: 'the lowest hilltop',
    high: 'the highest summit',
  },
  l: { key: 'l', name: 'Relay pinnacles', min: 0, max: 6, usual: 0, low: 'Relays on the land', high: 'Relays on sheer pinnacles' },
  p: { key: 'p', name: 'palette', min: 1, max: PALETTE_COUNT, usual: null, low: '', high: '' },
  r: { key: 'r', name: 'relief', min: 0, max: 9, usual: null, low: 'gentle land', high: 'deep valleys, sharp peaks' },
  s: { key: 's', name: 'tier', min: 1, max: TIER_COUNT, usual: null, low: 'I', high: 'V' },
  t: { key: 't', name: 'terraces', min: 0, max: 4, usual: 2, low: 'jagged', high: 'wide flat ledges' },
};

/** The dials, in the order a canonical code writes them (by letter). */
export const DIALS: readonly Dial[] = Object.values(DIAL_INFO);

export const dialInfo = (key: DialKey): Dial => DIAL_INFO[key];

export type Dials = Partial<Record<DialKey, number>>;

export interface LevelCode {
  seed: number;
  dials: Dials;
}

/** Hill frequency and relief per step of the h and r dials (the seed rolls within these ranges). */
const HILL_FREQ = { base: 0.035, step: 0.009 };
const RELIEF = { base: 0.7, step: 1 / 6 };

const clampDial = (key: DialKey, v: number) => Math.max(dialInfo(key).min, Math.min(dialInfo(key).max, Math.round(v)));

/** The h step nearest to a hill frequency, and the r step nearest to a relief (to show rolled values). */
export const hillDial = (freq: number) => clampDial('h', (freq - HILL_FREQ.base) / HILL_FREQ.step);
export const reliefDial = (relief: number) => clampDial('r', (relief - RELIEF.base) / RELIEF.step);

/** The palette (index) a seed rolls when the p dial is left out. */
export const rolledPalette = (seed: number) => hashString(`palette:${seed}`) % PALETTE_COUNT;

export type ParseResult = { ok: true; code: LevelCode } | { ok: false; error: string };

/** Reads a typed or linked code, in any letter case and dial order. */
export function parseLevelCode(text: string): ParseResult {
  const m = /^(\d+)(?:-([a-z0-9]*))?$/.exec(text.trim().toLowerCase());
  if (!m) return { ok: false, error: 'a level code is a number, maybe followed by a dash and dials, like 372120-h2k1' };
  const seed = Number(m[1]);
  if (!Number.isSafeInteger(seed) || seed < 1) return { ok: false, error: 'the number in a level code starts at 1' };
  const dials: Dials = {};
  const rest = m[2] ?? '';
  if (rest.length % 2) return { ok: false, error: 'each dial is a letter and one digit, like h2' };
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i] as DialKey;
    const dial = DIALS.find((d) => d.key === key);
    const v = Number(rest[i + 1]);
    if (!dial || !/\d/.test(rest[i + 1])) return { ok: false, error: `“${rest.slice(i, i + 2)}” is not a dial` };
    if (dials[key] !== undefined) return { ok: false, error: `the ${dial.name} dial (${key}) is set twice` };
    if (v < dial.min || v > dial.max) return { ok: false, error: `the ${dial.name} dial (${key}) goes from ${dial.min} to ${dial.max}` };
    dials[key] = v;
  }
  return { ok: true, code: { seed, dials } };
}

/**
 * Drops the dials that change nothing: those at their usual value, a palette equal to the one
 * the seed rolls, and a tier equal to `ownTier`, the code's own (index, 0-based).
 */
export function canonicalDials(seed: number, dials: Dials, ownTier: number): Dials {
  const out: Dials = {};
  for (const d of DIALS) {
    const v = dials[d.key];
    if (v === undefined || v === d.usual) continue;
    if (d.key === 'p' && v === rolledPalette(seed) + 1) continue;
    if (d.key === 's' && v === ownTier + 1) continue;
    out[d.key] = v;
  }
  return out;
}

/** Writes a code: the seed, then the dials given, alphabetically. */
export function formatLevelCode({ seed, dials }: LevelCode): string {
  const set = DIALS.filter((d) => dials[d.key] !== undefined).map((d) => `${d.key}${dials[d.key]}`);
  return set.length ? `${seed}-${set.join('')}` : String(seed);
}

/** The land a seed grows with these dials (c, e, h, r, t). */
export function terrainFor(seed: number, dials: Dials = {}): GeneratedTerrain {
  return generateTerrain({
    ...DEFAULT_TERRAIN,
    seed,
    maxStep: dials.c ?? DEFAULT_TERRAIN.maxStep,
    hillFreq: dials.h === undefined ? undefined : HILL_FREQ.base + dials.h * HILL_FREQ.step,
    relief: dials.r === undefined ? undefined : RELIEF.base + dials.r * RELIEF.step,
    terraces: dials.t,
    edge: dials.e === undefined ? undefined : (dials.e - 2) / 2,
  });
}

/** World options with the dials that act on placement (k) and on the Relays' tiles (l). */
export function worldOptionsFor(options: WorldOptions, dials: Dials = {}): WorldOptions {
  return {
    ...options,
    ...(dials.k === undefined ? {} : { keeperHeight: dials.k }),
    ...(dials.l === undefined ? {} : { pinnacle: dials.l }),
  };
}
