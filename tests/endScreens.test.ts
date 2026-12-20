import { describe, expect, it } from 'vitest';
import { CAMPAIGN, FREE_TIER, TIERS } from '../src/core/levels';
import { type WinSummary, wonHtml } from '../src/ui/endScreens';

const win = (w: Partial<WinSummary>): string =>
  String(
    wonHtml({
      energy: 10,
      goal: 5,
      share: 0.5,
      time: 30,
      par: 60,
      newBest: false,
      campaignLength: CAMPAIGN.length,
      campaign: 0,
      tier: 0,
      ...w,
    }),
  );

describe('the win screen', () => {
  it('offers the next campaign level by number', () => {
    expect(win({ campaign: 4 })).toContain('[Enter] level 6');
  });

  it('after the last campaign level, offers a new level at its tier', () => {
    const last = TIERS.length - 1;
    expect(win({ campaign: CAMPAIGN.length - 1, tier: last })).toContain(`[Enter] a new ${TIERS[last].name} level`);
  });

  it('a free level has no next level', () => {
    expect(win({ campaign: -1, tier: FREE_TIER })).not.toContain('[Enter]');
  });
});
