// Writes voice/README.md, the list of the Keeper's lines and their recording file names,
// from src/audio/taunts.ts. Run with: npm run voice-lines
import { writeFileSync } from 'node:fs';
import { voiceReadme } from '../src/audio/voiceDoc';

writeFileSync(new URL('../voice/README.md', import.meta.url), voiceReadme());
console.log('wrote voice/README.md');
