/**
 * Fingerprints of levels as the generator builds them: a hash of the land, the placements and
 * the palette for every campaign level, the tutorial and a fixed set of other codes, at their
 * usual tiers. tests/levelFingerprints.test.ts checks the generator still builds exactly these
 * levels for codes without dials. Regenerate only on purpose (this changes every level):
 *   npx tsx scripts/levelFingerprints.ts > tests/fixtures/levelFingerprints.json
 */
import { parseLevelCode } from '../src/core/levelCode';
import { CAMPAIGN, TUTORIAL, buildWorld, specFromCode } from '../src/core/levels';
import { hashString } from '../src/core/rng';
import { paletteFor } from '../src/render/palettes';

export const FINGERPRINT_CODES = [
  ...CAMPAIGN.map((s) => s.code),
  ...[1, 2, 3, 7, 42, 99, 1000, 12345, 372120, 999999],
];

/** Fingerprint of the level a code builds, through the same path as the game (code → spec → world). */
export function fingerprint(code: number): string {
  const parsed = parseLevelCode(String(code));
  if (!parsed.ok) throw new Error(parsed.error);
  const spec = code === TUTORIAL.code ? TUTORIAL : specFromCode(parsed.code);
  const w = buildWorld(spec);
  const terrain = w.terrain;
  const moss = w.stacks.flatMap((s, i) => (s.some((e) => e.kind === 'moss') ? [i] : []));
  const lamps = w.lamps.map((l) => `${l.cell}:${l.yaw.toFixed(6)}`);
  const parts = [
    Array.from(terrain.heights).join(','),
    w.keeper.cell,
    w.player.cell,
    w.relays.map((r) => r.cell).join(','),
    lamps.join(','),
    moss.join(','),
    paletteFor(code, spec.dials?.p).name,
  ];
  return hashString(parts.join('|')).toString(16);
}

if (process.argv[1]?.endsWith('levelFingerprints.ts')) {
  const out: Record<string, string> = {};
  for (const code of [...FINGERPRINT_CODES, TUTORIAL.code]) out[code] = fingerprint(code);
  console.log(JSON.stringify(out, null, 2));
}
