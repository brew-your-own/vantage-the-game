import { describe, expect, it } from 'vitest';
import { notesFromGithub, notesFromGitLog } from '../scripts/releaseNotes';
import { markdown } from '../src/ui/markdown';
import { releaseNotesHtml } from '../src/ui/releaseNotes';

const md = (text: string) => markdown(text).markup.replace(/\s*\n\s*/g, '');

describe('markdown', () => {
  it('headings, paragraphs and inline marks', () => {
    expect(md('### Added\nTwo lines,\none *paragraph*.')).toBe('<h4>Added</h4><p>Two lines, one <i>paragraph</i>.</p>');
    expect(md('**bold with `code`** and 2 * 3 * 4')).toBe('<p><b>bold with <code>code</code></b> and 2 * 3 * 4</p>');
  });

  it('nested lists', () => {
    expect(md('- **a:**\n  - b\n  - c\n- d')).toBe('<ul><li><b>a:</b><ul><li>b</li><li>c</li></ul></li><li>d</li></ul>');
    expect(md('1. a\n2. b\n\nafter')).toBe('<ol><li>a</li><li>b</li></ol><p>after</p>');
  });

  it('a table inside a list item', () => {
    expect(md('- Par:\n\n  | Tier | Par |\n  |---|---|\n  | I | 2:00 |\n\n- next')).toBe(
      '<ul><li>Par:<div class="scroll"><table><tr><th>Tier</th><th>Par</th></tr><tr><td>I</td><td>2:00</td></tr></table></div></li><li>next</li></ul>',
    );
  });

  it('links, http(s) only', () => {
    expect(md('[`1-l4`](https://x.io/?a=1&b=2)')).toBe(
      '<p><a href="https://x.io/?a=1&amp;b=2" target="_blank" rel="noopener"><code>1-l4</code></a></p>',
    );
    expect(md('see https://x.io/y.')).toBe('<p>see <a href="https://x.io/y" target="_blank" rel="noopener">https://x.io/y</a>.</p>');
    expect(md('[a](javascript:alert)')).not.toContain('<a');
  });

  it('markup in the text shows as text', () => {
    expect(md('- <img src=x> `<`')).toBe('<ul><li>&lt;img src=x&gt; <code>&lt;</code></li></ul>');
  });
});

describe('release notes', () => {
  const release = (tag: string, published_at: string, body: string | null, draft = false) => ({
    tag_name: tag,
    name: tag,
    draft,
    published_at,
    html_url: `https://github.com/r/${tag}`,
    body,
  });

  it('GitHub releases: newest first, no drafts, without the lines each one ends with', () => {
    const body = 'New.\r\n\r\nPlay it at https://x.io/\r\n\r\n**Full Changelog**: https://github.com/compare';
    const notes = notesFromGithub([
      [release('v1.0.0', '2026-01-01T00:00:00Z', null), release('v2.0.0', '2026-03-01T00:00:00Z', 'x', true)],
      [release('v1.1.0', '2026-02-01T00:00:00Z', body)],
    ]);
    expect(notes.releases.map((r) => r.tag)).toEqual(['v1.1.0', 'v1.0.0']);
    expect(notes.releases[0]).toMatchObject({ body: 'New.' });
    const page = releaseNotesHtml(notes, 'v1.1.0').markup;
    expect(page.match(/this version/g)).toHaveLength(1);
    expect(page).toContain('No notes for this one.');
  });

  it('the git log: commits by tag, unreleased ones first', () => {
    const commit = (hash: string, refs: string, subject: string, body = '') =>
      `${[hash, '2026-01-01T00:00:00Z', refs, subject, body].join('\x1f')}\x1e\n`;
    const notes = notesFromGitLog(
      commit('c3', 'HEAD -> main, origin/main', '[main] <b>new</b>', 'Why.\n\nCo-Authored-By: X <x@y.z>\n') +
        commit('c2', 'tag: v1.10.0, tag: v1.9.0', 'two') +
        commit('c1', '', 'one'),
    );
    expect(notes.releases).toMatchObject([
      { tag: null, commits: [{ hash: 'c3', subject: '<b>new</b>', body: 'Why.' }] },
      { tag: 'v1.10.0', commits: [{ hash: 'c2' }, { hash: 'c1', body: '' }] },
    ]);
    const page = releaseNotesHtml(notes, 'v1.10.0-1-gc3').markup;
    expect(page).toContain('Unreleased');
    expect(page).toContain('&lt;b&gt;new&lt;/b&gt;');
  });
});
