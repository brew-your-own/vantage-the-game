import { describe, expect, it } from 'vitest';
import { TIERS } from '../src/core/levels';
import { lostHtml, tutorialDoneHtml } from '../src/ui/endScreens';
import { Messages } from '../src/ui/messages';
import { tierLabel, tierSummary } from '../src/ui/tiers';

/** The parts of an element the message line writes to. */
const fakeElement = () => ({ textContent: '', className: '', style: { opacity: '0' } }) as unknown as HTMLElement;

describe('the message line', () => {
  it('shows a message, then fades it when its time is up', () => {
    const el = fakeElement();
    const m = new Messages(el);
    m.show('out of sight', { error: true, seconds: 1 });
    expect([el.textContent, el.className, el.style.opacity]).toEqual(['out of sight', 'error', '1']);
    m.update(0.6);
    expect(el.style.opacity).toBe('1');
    m.update(0.6);
    expect(el.style.opacity).toBe('0');
  });

  it('a hint stays up over the messages that follow, until its time is up', () => {
    const el = fakeElement();
    const m = new Messages(el);
    m.show('hide from the beam', { hint: true, seconds: 3 });
    m.show('harvested a shard');
    expect(el.textContent).toBe('hide from the beam');
    m.update(3.1);
    m.show('harvested a shard');
    expect([el.textContent, el.className]).toEqual(['harvested a shard', '']);
  });

  it('a new level drops the hint at once', () => {
    const el = fakeElement();
    const m = new Messages(el);
    m.show('hide from the beam', { hint: true, seconds: 30 });
    m.clearHint();
    m.show('level 2');
    expect(el.textContent).toBe('level 2');
  });
});

describe('tier names and summaries', () => {
  it('a numeral and a name, past the numerals too', () => {
    expect(tierLabel(0)).toBe(`I · ${TIERS[0].name}`);
    expect(tierLabel(TIERS.length - 1)).toBe(`V · ${TIERS[TIERS.length - 1].name}`);
  });

  it('what each tier asks: Relays, their beams, and a hunting Keeper from Crags on', () => {
    expect(tierSummary(0)).toMatch(/^3 Relays · reach 10 · beam ×1 /);
    expect(tierSummary(0)).not.toContain('Relay beam');
    expect(tierSummary(1)).toContain('1 Relay beam ·');
    expect(tierSummary(2)).toContain('2 Relay beams ·');
    expect(tierSummary(2)).not.toContain('hunts');
    expect(tierSummary(3)).toContain('3 Relay beams that hold you');
    expect(tierSummary(3)).toMatch(/the Keeper hunts \(5s search\)$/);
  });
});

describe('the other end screens', () => {
  it('a lost level says what put the light out', () => {
    expect(String(lostHtml('beam'))).toContain('The Keeper drained your last energy.');
    expect(String(lostHtml('moth'))).toContain('A moth fed on your last energy.');
    expect(String(lostHtml('beam'))).toContain('[Enter] retry this level · [P] watch playback · [M]');
    expect(String(lostHtml('beam', true))).toContain('[Enter] retry this level · [M]');
  });

  it('the tutorial leads on to level 1', () => {
    expect(String(tutorialDoneHtml())).toContain('[Enter] level 1');
  });
});
