import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { escapeHtml, html, trusted } from '../src/ui/html';

describe('html templates', () => {
  it('escape text inserted into them', () => {
    const name = '<img src=x onerror=alert(1)>';
    expect(html`<b>${name}</b>`.markup).toBe('<b>&lt;img src=x onerror=alert(1)&gt;</b>');
    expect(html`<p title="${'a" onclick="x'}">`.markup).toBe('<p title="a&quot; onclick=&quot;x">');
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('keep markup built by html, and lists of it', () => {
    const star = (on: boolean) => html`<span class="${on ? 'on' : 'off'}">★</span>`;
    expect(html`<p>${star(true)}${[star(false), ' & ', 3]}</p>`.markup).toBe(
      '<p><span class="on">★</span><span class="off">★</span> &amp; 3</p>',
    );
  });

  it('show nothing for null, undefined and false', () => {
    expect(html`a${null}b${undefined}c${false}d`.markup).toBe('abcd');
    expect(html`${0}`.markup).toBe('0');
  });

  it('keep trusted markup as it is', () => {
    expect(html`<svg>${trusted('<path d="M0 0"/>')}</svg>`.markup).toBe('<svg><path d="M0 0"/></svg>');
  });
});

describe('the page', () => {
  /** Every TypeScript file under src/. */
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });

  it('gets its markup only through setHtml', () => {
    const offenders = files('src')
      .filter((f) => !f.endsWith(join('ui', 'html.ts')))
      .flatMap((f) =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((line, i) => ({ where: `${f}:${i + 1}`, line }))
          .filter(({ line }) => /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/.test(line)),
      )
      .map(({ where }) => where);
    expect(offenders).toEqual([]);
  });
});
