import { LEVELS_PER_TIER, PAR, TIERS, parFor } from './levels';
import { MOSS_DENSITY } from './world';

/** What a line of the tier flyover's commentary shows. */
export type Focus =
  /** The whole island, from above. */
  | 'island'
  /** Every Relay. */
  | 'relays'
  /** One Relay, with the tiles it can be drained from lit up. */
  | 'reach'
  /** The Relays that carry a lamp. */
  | 'relayLamps'
  /** The Keeper on its summit. */
  | 'keeper'
  /** The moss on the land. */
  | 'moss'
  /** The Wisp's starting body. */
  | 'start';

export interface Change {
  focus: Focus;
  title: string;
  text: string;
  /** The Keeper's beam acts it out: swings to and fro, searching (instead of sweeping). */
  demo?: 'search';
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const times = (x: number) => `×${Math.round(x * 100) / 100}`;

/**
 * The commentary for stepping up to tier `t` (1 and up): one line per thing that changed
 * since the tier before, each with what the flyover should show while it is read. It opens
 * on the island and closes on the Wisp's start.
 */
export function tierChanges(t: number): Change[] {
  const tier = TIERS[t];
  const prev = TIERS[t - 1];
  if (!tier || !prev) return [];
  const o = tier.options;
  const p = prev.options;
  const first = t * LEVELS_PER_TIER + 1;
  const lines: Change[] = [
    {
      focus: 'island',
      title: `Tier ${ROMAN[t] ?? t + 1} · ${tier.name}`,
      text: `Levels ${first} to ${first + LEVELS_PER_TIER - 1}. Here is what changes.`,
    },
  ];
  const add = (focus: Focus, title: string, text: string, demo?: Change['demo']) =>
    lines.push({ focus, title, text, ...(demo ? { demo } : {}) });

  if (o.relays !== p.relays) {
    add(
      'relays',
      `${o.relays} Relays`,
      `${o.relays} Relays feed the Keeper now, ${o.relays - p.relays} more than before. Drain them all to darken its lamp.`,
    );
  }
  if (o.relayReach !== undefined && o.relayReach !== p.relayReach) {
    add(
      'reach',
      `Reach ${o.relayReach}`,
      `Drain a Relay from within ${o.relayReach} tiles, not ${p.relayReach}: you must climb closer to each one.`,
    );
  }
  const lamps = o.relayLamps ?? 0;
  const prevLamps = p.relayLamps ?? 0;
  if (lamps > prevLamps) {
    add(
      'relayLamps',
      prevLamps === 0 ? 'Relay beams' : `${lamps} Relay beams`,
      prevLamps === 0
        ? 'A Relay carries a beam of its own: short, slow and weaker than the Keeper’s, but it drains you as it sweeps past.'
        : `${lamps} Relays carry beams now, ${lamps - prevLamps} more than before.`,
    );
  }
  if (o.relayLampsHold && !p.relayLampsHold) {
    add(
      'relayLamps',
      'Relay beams hold you',
      'Relay beams no longer sweep past: they hold you like the Keeper’s. Get out of their reach, or into cover.',
    );
  }
  const faster = (o.beamScale ?? 1) !== (p.beamScale ?? 1);
  const harder = (o.drainScale ?? 1) !== (p.drainScale ?? 1);
  if (faster || harder) {
    const parts = [
      faster ? `turns faster (${times(o.beamScale ?? 1)})` : '',
      harder ? `drains harder (${times(o.drainScale ?? 1)})` : '',
    ].filter(Boolean);
    add('keeper', 'A stronger beam', `The Keeper’s beam ${parts.join(' and ')}.`);
  }
  if (o.searchTime && !p.searchTime) {
    add(
      'keeper',
      'The Keeper hunts',
      `Slip out of its beam and it searches where it saw you last, for ${o.searchTime} seconds. Find real cover, or scatter: scattering lands you out of its sight.`,
      'search',
    );
  } else if (o.searchTime && p.searchTime && o.searchTime > p.searchTime) {
    add('keeper', 'A longer hunt', `The Keeper searches for ${o.searchTime} seconds now, not ${p.searchTime}.`);
  }
  const fade = o.keeperFade ?? 1;
  if (fade < (p.keeperFade ?? 1)) {
    add(
      'keeper',
      fade === 0 ? 'No fading' : 'Less fading',
      fade === 0
        ? 'Its beam no longer weakens as you drain Relays: the climb to the summit stays dangerous.'
        : 'Its beam weakens less as you drain Relays: it stays wide and fast to the end.',
    );
  }
  const moss = o.mossDensity ?? MOSS_DENSITY;
  const prevMoss = p.mossDensity ?? MOSS_DENSITY;
  const hatch = o.hatchScale ?? 1;
  const prevHatch = p.hatchScale ?? 1;
  if (moss < prevMoss || hatch > prevHatch) {
    const parts = [
      moss < prevMoss ? `Less moss to live on (${Math.round(moss * 1000) / 10}% of the tiles)` : '',
      hatch > prevHatch ? `Moths hatch ${times(hatch)} as fast where the beam lights it` : '',
    ].filter(Boolean);
    add('moss', 'Leaner land', `${parts.join(', and ')}.`);
  }
  const par = parFor(o.relays, tier.par ?? PAR);
  const prevPar = parFor(o.relays, prev.par ?? PAR);
  add(
    'keeper',
    'Stars',
    `Par ${clock(par)}${par < prevPar ? `, a faster pace than in ${prev.name}` : ''}, and hold ${Math.round(tier.energyShare * 100)}% of the island’s energy at the summit` +
      (tier.energyShare > prev.energyShare ? `, up from ${Math.round(prev.energyShare * 100)}%.` : '.'),
  );
  add('start', `Level ${first}`, 'You start here. Good luck.');
  return lines;
}
