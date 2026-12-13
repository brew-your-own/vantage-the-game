import { describe, expect, it } from 'vitest';
import { TIERS } from '../src/core/levels';
import { tierChanges } from '../src/core/tierChanges';

describe('the tier flyover commentary', () => {
  it('opens on the island, closes on the start, and covers each step up', () => {
    for (let t = 1; t < TIERS.length; t++) {
      const lines = tierChanges(t);
      expect(lines[0].focus).toBe('island');
      expect(lines[0].title).toContain(TIERS[t].name);
      expect(lines.at(-1)!.focus).toBe('start');
      expect(lines.some((l) => l.title === 'Stars')).toBe(true);
      for (const l of lines) expect(l.text.length).toBeGreaterThan(10);
    }
  });

  it('names what each tier brings', () => {
    const focus = (t: number) => tierChanges(t).map((l) => l.title);
    expect(focus(1)).toContain('Relay beams');
    expect(focus(3)).toContain('The Keeper hunts');
    expect(focus(3)).toContain('Relay beams hold you');
    expect(focus(4)).toContain('A longer hunt');
    // Crags keeps Ridges' five Relays: no line about the count.
    expect(tierChanges(3).some((l) => l.focus === 'relays')).toBe(false);
  });

  it('has nothing to say before the first tier', () => {
    expect(tierChanges(0)).toEqual([]);
  });
});
