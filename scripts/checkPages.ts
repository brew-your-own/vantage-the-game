// Checks a GitHub Pages deploy: every file of the build is served in full.
// Pages once served some files of a good build as 0 bytes (v1.7.1, 2026-12-14), and nothing
// noticed until players did. Runs with Node alone (no install), in CI after each deploy:
//
//   node scripts/checkPages.ts manifest dist > pages.json   what the build holds; fails on an empty file
//   node scripts/checkPages.ts verify <site url> pages.json  each file served with status 200, at its size
//                                       [tries] [seconds]      retried this often, this far apart (10, 30)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Bytes of each file of the build, by its path in the site (`assets/index-abc.js`). */
type Manifest = Record<string, number>;

/** How long to wait for Pages to serve a new deploy everywhere, by default: tries, seconds apart. */
const TRIES = 10;
const WAIT_S = 30;

function files(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    return e.isDirectory() ? files(path, root) : [relative(root, path).split('\\').join('/')];
  });
}

function manifest(dir: string): Manifest {
  const out: Manifest = {};
  for (const f of files(dir).sort()) out[f] = statSync(join(dir, f)).size;
  return out;
}

/** What is wrong with one file as served, or null when it is served in full. */
async function problem(base: string, path: string, size: number, bust: string): Promise<string | null> {
  try {
    // Plain bytes (no compression), past any cache of an older deploy.
    const res = await fetch(`${base}${path}?deploy=${bust}`, { headers: { 'accept-encoding': 'identity' }, cache: 'no-store' });
    const got = (await res.arrayBuffer()).byteLength;
    if (res.status !== 200) return `status ${res.status}`;
    if (got !== size) return `${got} bytes, built ${size}`;
    return null;
  } catch (e) {
    return `fetch failed: ${(e as Error).message}`;
  }
}

async function verify(url: string, file: string, tries = TRIES, wait = WAIT_S): Promise<boolean> {
  const base = url.endsWith('/') ? url : `${url}/`;
  const built = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
  const bust = String(Date.now());
  let pending = Object.keys(built);
  console.log(`checking ${pending.length} files at ${base}`);
  for (let t = 1; t <= tries; t++) {
    const results = await Promise.all(pending.map(async (p) => [p, await problem(base, p, built[p], bust)] as const));
    const bad = results.filter(([, why]) => why !== null);
    if (!bad.length) {
      console.log(`all ${Object.keys(built).length} files served in full`);
      return true;
    }
    const last = t === tries;
    console.log(`try ${t}/${tries}: ${bad.length} not served in full${last ? '' : `, again in ${wait} s`}`);
    for (const [p, why] of bad) console.log(`  ${p}: ${why}`);
    pending = bad.map(([p]) => p);
    if (!last) await new Promise((r) => setTimeout(r, wait * 1000));
  }
  console.log('Pages is not serving this build in full: re-run the deploy (Actions, the run, "Re-run all jobs").');
  return false;
}

const [mode, a, b, tries, wait] = process.argv.slice(2);
if (mode === 'manifest' && a) {
  const m = manifest(a);
  const empty = Object.keys(m).filter((f) => m[f] === 0);
  if (empty.length) {
    console.error(`empty files in the build: ${empty.join(', ')}`);
    process.exit(1);
  }
  console.log(JSON.stringify(m));
} else if (mode === 'verify' && a && b) {
  if (!(await verify(a, b, Number(tries) || TRIES, Number(wait) || WAIT_S))) process.exit(1);
} else {
  console.error('usage: node scripts/checkPages.ts manifest <dist> | verify <site url> <manifest.json> [tries] [seconds]');
  process.exit(2);
}
