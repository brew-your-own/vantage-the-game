// Makes release-notes.json, which the release notes page shows (src/ui/releaseNotes.ts):
//   - deploys: the GitHub releases, from the file RELEASES_FILE names (deploy.yml fetches it)
//   - dev and local builds: the git log by tag, read again on each request in dev
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import type { ReleaseNotes } from '../src/ui/releaseNotes.ts';

const FILE = 'release-notes.json';

/** The fields used of a release, as GitHub's API gives it. */
interface GithubRelease {
  tag_name: string;
  name: string | null;
  draft: boolean;
  published_at: string;
  html_url: string;
  body: string | null;
}

/** Lines every release ends with, no use inside the game: a link to it, and to the full changelog. */
const BOILERPLATE = /^(Play it at https?:\/\/\S+|\*\*Full Changelog\*\*: .*)$/gm;

/** From GitHub's list of releases (one array, or one per page). */
export function notesFromGithub(pages: GithubRelease[] | GithubRelease[][]): ReleaseNotes {
  const releases = (pages.flat() as GithubRelease[])
    .filter((r) => !r.draft)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .map((r) => ({
      tag: r.tag_name,
      name: r.name || r.tag_name,
      date: r.published_at,
      url: r.html_url,
      body: (r.body ?? '').replace(/\r/g, '').replace(BOILERPLATE, '').trim(),
    }));
  return { source: 'github', releases };
}

/** Fields of a commit end with 0x1f, commits with 0x1e. */
const LOG_FORMAT = '%H%x1f%cI%x1f%D%x1f%s%x1f%b%x1e';

/** From `git log --format=LOG_FORMAT`: each version tag starts a release, holding the commits down to the next one. */
export function notesFromGitLog(log: string): ReleaseNotes {
  const releases: Extract<ReleaseNotes, { source: 'git' }>['releases'] = [];
  for (const record of log.split('\x1e')) {
    if (!record.trim()) continue;
    const [hash, date, refs, subject, body] = record.trim().split('\x1f');
    const tag = refs
      .split(', ')
      .filter((r) => r.startsWith('tag: v'))
      .map((r) => r.slice('tag: '.length))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
    if (tag || !releases.length) releases.push({ tag: tag ?? null, date, commits: [] });
    releases[releases.length - 1].commits.push({
      hash,
      subject: subject.replace(/^\[[^\]]+\] /, ''),
      body: body.replace(/^Co-Authored-By: .*$/gim, '').trim(),
    });
  }
  return { source: 'git', releases };
}

function gitNotes(): ReleaseNotes {
  try {
    const args = ['log', '--decorate=short', `--format=${LOG_FORMAT}`];
    return notesFromGitLog(execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    // Not a git checkout.
    return { source: 'git', releases: [] };
  }
}

/** Serves release-notes.json in dev, and adds it to a build. */
export function releaseNotes(): Plugin {
  return {
    name: 'release-notes',
    configureServer(server) {
      server.middlewares.use(`/${FILE}`, (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(gitNotes()));
      });
    },
    generateBundle() {
      const file = process.env.RELEASES_FILE;
      const notes = file ? notesFromGithub(JSON.parse(readFileSync(file, 'utf8'))) : gitNotes();
      this.emitFile({ type: 'asset', fileName: FILE, source: JSON.stringify(notes) });
    },
  };
}
