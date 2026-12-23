import { REPO_URL, VERSION, versionUrl } from '../version';
import { find } from './dom';
import { type Html, html, setHtml } from './html';
import { markdown } from './markdown';

export interface Commit {
  hash: string;
  subject: string;
  body: string;
}

/** What release-notes.json holds (scripts/releaseNotes.ts makes it), newest first. */
export type ReleaseNotes =
  /** A deployed build: the GitHub releases, their notes in markdown. */
  | { source: 'github'; releases: { tag: string; name: string; date: string; url: string; body: string }[] }
  /** Dev and local builds: the git log by tag; `tag` is null for commits not released yet. */
  | { source: 'git'; releases: { tag: string | null; date: string; commits: Commit[] }[] };

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' });
const link = (url: string, text: string) => html`<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

function commitHtml(c: Commit): Html {
  const hash = link(`${REPO_URL}/commit/${c.hash}`, c.hash.slice(0, 7));
  return html`<li>${hash} ${c.body ? html`<details><summary>${c.subject}</summary><pre>${c.body}</pre></details>` : c.subject}</li>`;
}

/** The notes as markup; the release that is the running `version` is marked. */
export function releaseNotesHtml(notes: ReleaseNotes, version: string): Html {
  if (!notes.releases.length) return html`<p class="note">No release notes in this build.</p>`;
  const mark = (tag: string | null) => tag === version && html`<span class="here">this version</span>`;
  if (notes.source === 'github') {
    return html`${notes.releases.map(
      (r) => html`<section><h3>${r.name} ${mark(r.tag)} <small>${day(r.date)} · ${link(r.url, 'on GitHub')}</small></h3>
        ${r.body ? markdown(r.body) : html`<p class="note">No notes for this one.</p>`}</section>`,
    )}`;
  }
  return html`<p class="note">Not a released build: this is the git log, by tag.</p>
    ${notes.releases.map(
      (
        r,
      ) => html`<section><h3>${r.tag ?? 'Unreleased'} ${mark(r.tag)} <small>${day(r.date)} · ${r.commits.length} commit${r.commits.length === 1 ? '' : 's'}</small></h3>
        <ul class="commits">${r.commits.map(commitHtml)}</ul></section>`,
    )}`;
}

/** The release notes page, opened from the version number in the menu. */
export class ReleaseNotesScreen {
  constructor(private readonly el: HTMLElement) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(): void {
    this.el.style.display = 'flex';
    this.el.scrollTop = 0;
    this.render(html`<p class="note">Loading…</p>`);
    void this.load();
  }

  hide(): void {
    this.el.style.display = 'none';
  }

  /** Fetched each time it opens: the dev server reads the git log afresh. */
  private async load(): Promise<void> {
    let content: Html;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}release-notes.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      content = releaseNotesHtml((await res.json()) as ReleaseNotes, VERSION);
    } catch {
      content = html`<p class="bad">The release notes couldn’t be loaded. They are also ${link(`${REPO_URL}/releases`, 'on GitHub')}.</p>`;
    }
    this.render(content);
  }

  private render(content: Html): void {
    setHtml(
      this.el,
      html`<div class="box">
        <h2>Release notes <button id="notes-close">close [Esc]</button></h2>
        <p class="note">You are playing ${link(versionUrl(), VERSION)}.</p>
        ${content}
      </div>`,
    );
    find(this.el, '#notes-close').addEventListener('click', () => this.hide());
  }
}
