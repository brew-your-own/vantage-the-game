import { describe, expect, it } from 'vitest';
import { levelName } from '../src/ui/statsScreen';

describe('a level’s name on the high scores', () => {
  it('a campaign level: its number', () => {
    expect(String(levelName(12, '254882'))).toBe('12');
  });

  it('any other: its full code, linked to the level maker', () => {
    const name = String(levelName(null, '372120-l5s5'));
    expect(name).toMatch(/^code <button /);
    expect(name).toContain('data-maker="372120-l5s5"');
    expect(name).toContain('>372120-l5s5</button>');
  });

  it('a code that can’t be read as a level: plain text', () => {
    expect(String(levelName(null, '<b>not a code</b>'))).toBe('code &lt;b&gt;not a code&lt;/b&gt;');
  });
});
