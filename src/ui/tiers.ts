import { TIERS } from '../core/levels';

/** Tier numerals as players see them. */
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

export const tierLabel = (t: number) => `${ROMAN[t] ?? t + 1} · ${TIERS[t].name}`;

/** What a tier asks of the player, in a few words. */
export function tierSummary(t: number): string {
  const o = TIERS[t].options;
  const lamps = o.relayLamps
    ? ` · ${o.relayLamps} Relay beam${o.relayLamps > 1 ? 's' : ''}${o.relayLampsHold ? ' that hold you' : ''}`
    : '';
  const hunt = o.searchTime ? ` · the Keeper hunts (${o.searchTime}s search)` : '';
  return `${o.relays} Relays${lamps} · reach ${o.relayReach} · beam ×${o.beamScale} · drain ×${o.drainScale} · Moths ×${o.hatchScale}${hunt}`;
}
