import { describe, expect, it } from 'vitest';
import { CAMPAIGN, specFromText } from '../src/core/levels';
import { levelName, playButton } from '../src/ui/statsScreen';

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

describe('a level’s play button on the high scores', () => {
  const button = (campaign: number | null, code: string, top = 4) => String(playButton({ campaign, code }, top) ?? '');

  it('campaign levels and any other level that can be read', () => {
    expect(button(12, String(CAMPAIGN[11].code), 1)).toContain(`data-play="${CAMPAIGN[11].code}"`);
    expect(button(null, '372120-l5s5')).toContain('data-play="372120-l5s5"');
    expect(button(null, '777', 1)).toContain('data-play="777"');
  });

  it('a campaign level’s code plays that campaign level', () => {
    for (const s of CAMPAIGN) expect(specFromText(String(s.code))).toEqual(s);
  });

  it('disabled while its tier is locked', () => {
    const locked = button(null, '372120-l5s5', 3);
    expect(locked).toContain('disabled');
    expect(locked).toContain('unlock tier V');
    expect(locked).not.toContain('data-play');
  });

  it('none for a code that can’t be read as a level', () => {
    expect(button(null, '<b>not a code</b>')).toBe('');
  });
});
