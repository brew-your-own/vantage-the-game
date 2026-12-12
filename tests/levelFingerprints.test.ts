import { describe, expect, it } from 'vitest';
import { fingerprint } from '../scripts/levelFingerprints';
import fingerprints from './fixtures/levelFingerprints.json';

// Recorded before level codes had dials: a code without dials must still build exactly the
// same level (land, Keeper, start, Relays and their lamps, moss, palette).
describe('levels without dials', () => {
  it('are built exactly as before', () => {
    for (const [code, print] of Object.entries(fingerprints as Record<string, string>)) {
      expect(fingerprint(Number(code)), `code ${code}`).toBe(print);
    }
  });
});
