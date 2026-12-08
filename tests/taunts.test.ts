import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAP, TAUNTS, TauntDirector, type TauntTrigger } from '../src/audio/taunts';
import { voiceReadme } from '../src/audio/voiceDoc';

describe('the Keeper taunts', () => {
  it('always speak the story beats, interrupting', () => {
    const d = new TauntDirector(1);
    for (const t of ['firstSight', 'dark', 'lost', 'won'] as TauntTrigger[]) {
      const r = d.pick(t, 0);
      expect(r?.interrupt).toBe(true);
      expect(TAUNTS[t]).toContain(r!.line);
    }
  });

  it('keep a gap between ordinary taunts', () => {
    const d = new TauntDirector(2);
    expect(d.pick('start', 0)).not.toBeNull();
    expect(d.pick('lowEnergy', GAP - 0.1)).toBeNull();
    expect(d.pick('lowEnergy', GAP + 0.1)).not.toBeNull();
  });

  it('respect per-trigger cooldowns', () => {
    const d = new TauntDirector(3);
    expect(d.pick('lowEnergy', 0)).not.toBeNull();
    expect(d.pick('lowEnergy', 20)).toBeNull();
    expect(d.pick('lowEnergy', 41)).not.toBeNull();
  });

  it('never repeat a line twice in a row for a trigger', () => {
    const d = new TauntDirector(4);
    let prev = '';
    for (let i = 0; i < 30; i++) {
      const r = d.pick('won', i)!;
      expect(r.line.id).not.toBe(prev);
      prev = r.line.id;
    }
  });

  it('are deterministic for a seed', () => {
    const run = () => {
      const d = new TauntDirector(9);
      return Array.from({ length: 40 }, (_, i) => d.pick('spotted', i * 10)?.line.id ?? null);
    };
    expect(run()).toEqual(run());
  });

  it('have unique ids that make plain file names', () => {
    const ids = Object.values(TAUNTS).flatMap((ls) => ls.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('the voice folder', () => {
  const dir = new URL('../voice/', import.meta.url);

  it('has an up-to-date list of lines (npm run voice-lines)', () => {
    expect(readFileSync(new URL('README.md', dir), 'utf8')).toBe(voiceReadme());
  });

  it('holds only recordings named after a line', () => {
    const ids = new Set(Object.values(TAUNTS).flatMap((ls) => ls.map((l) => l.id)));
    const strays = readdirSync(dir)
      .filter((f) => f !== 'README.md' && !f.startsWith('.'))
      .filter((f) => !(f.endsWith('.mp3') && ids.has(f.slice(0, -4))));
    expect(strays).toEqual([]);
  });
});
