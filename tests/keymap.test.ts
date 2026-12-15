import { describe, expect, it } from 'vitest';
import { ACTIONS, DEFAULT_KEYS, actionFor, parseKeyMap, rebind } from '../src/input/keymap';
import { migrateKeys } from '../src/storage/settings';

describe('key remapping', () => {
  it('defaults give every action its own key', () => {
    expect(new Set(ACTIONS.map((a) => DEFAULT_KEYS[a])).size).toBe(ACTIONS.length);
    expect(actionFor(DEFAULT_KEYS, 'H')).toBe('harvest');
    expect(actionFor(DEFAULT_KEYS, 'q')).toBeNull();
  });

  it('rebinding to a used key swaps the two', () => {
    const m = rebind(DEFAULT_KEYS, 'harvest', 'f');
    expect(m.harvest).toBe('f');
    expect(m.feed).toBe('h');
    expect(new Set(ACTIONS.map((a) => m[a])).size).toBe(ACTIONS.length);
  });

  it('refuses reserved keys and restores stored maps safely', () => {
    expect(rebind(DEFAULT_KEYS, 'harvest', 'Escape')).toBe(DEFAULT_KEYS);
    // A dead key (` or an accent on many European layouts) can't be bound.
    expect(rebind(DEFAULT_KEYS, 'musicPanel', 'Dead')).toBe(DEFAULT_KEYS);
    expect(parseKeyMap(null)).toEqual(DEFAULT_KEYS);
    expect(parseKeyMap({ harvest: 'e', transfer: 42 })).toMatchObject({ harvest: 'e', transfer: 'r' });
    const m = parseKeyMap({ harvest: 'r' });
    expect(m.harvest).toBe('r');
    expect(m.transfer).toBe('h');
  });

  it('moves scatter from the old default X to T, keeping the player’s own choices', () => {
    expect(DEFAULT_KEYS.scatter).toBe('t');
    const old = { ...DEFAULT_KEYS, scatter: 'x', harvest: 'e' };
    expect(parseKeyMap(migrateKeys(old, undefined))).toMatchObject({ scatter: 't', harvest: 'e' });
    // Saved since the change: an X there is the player's own.
    expect(parseKeyMap(migrateKeys(old, 2)).scatter).toBe('x');
    expect(parseKeyMap(migrateKeys({ scatter: 'g' }, undefined)).scatter).toBe('g');
  });
});
