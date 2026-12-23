import { type Html, html } from './html';

/**
 * The markdown the release notes use, as markup: headings, nested lists, tables, paragraphs,
 * bold, italics, code and links. Everything goes through `html`, so markup in the text shows
 * as text, and only http(s) links become links.
 */
export function markdown(text: string): Html {
  return html`${blocks(text.replace(/\r/g, '').split('\n'))}`;
}

const HEADING = /^#{1,6} +(.*)$/;
const ITEM = /^([-*]|\d+\.) +(.*)$/;
const startsBlock = (line: string) => !line.trim() || HEADING.test(line) || ITEM.test(line) || line.startsWith('|');
const indented = (line: string) => /^\s{2}/.test(line);

function blocks(lines: string[]): Html[] {
  const out: Html[] = [];
  let i = 0;
  /** Takes lines from `i` on while they pass. */
  const take = (pass: (line: string) => boolean): string[] => {
    const from = i;
    while (i < lines.length && pass(lines[i])) i++;
    return lines.slice(from, i);
  };
  while (i < lines.length) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    if (!line.trim()) i++;
    else if (heading) {
      out.push(html`<h4>${inline(heading[1])}</h4>`);
      i++;
    } else if (line.startsWith('|')) out.push(table(take((l) => l.startsWith('|'))));
    else if (ITEM.test(line)) {
      const ordered = /^\d/.test(line);
      const items: Html[] = [];
      for (let m = ITEM.exec(line); m; m = i < lines.length ? ITEM.exec(lines[i]) : null) {
        i++;
        // What belongs to the item is indented under it, blank lines between included.
        const rest = take((l) => !l.trim() || indented(l)).map((l) => l.replace(/^\s{2}/, ''));
        const nested = rest.findIndex(startsBlock);
        const own = nested < 0 ? rest : rest.slice(0, nested);
        items.push(html`<li>${inline([m[2], ...own].join(' '))}${nested >= 0 && blocks(rest.slice(nested))}</li>`);
      }
      out.push(ordered ? html`<ol>${items}</ol>` : html`<ul>${items}</ul>`);
    } else {
      i++;
      out.push(html`<p>${inline([line, ...take((l) => !startsBlock(l))].map((l) => l.trim()).join(' '))}</p>`);
    }
  }
  return out;
}

function table(lines: string[]): Html {
  const rows = lines.map((l) =>
    l
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim()),
  );
  const ruled = rows.length > 1 && rows[1].every((c) => /^:?-+:?$/.test(c));
  const body = ruled ? rows.slice(2) : rows;
  return html`<div class="scroll"><table>${ruled && html`<tr>${rows[0].map((c) => html`<th>${inline(c)}</th>`)}</tr>`}
    ${body.map((r) => html`<tr>${r.map((c) => html`<td>${inline(c)}</td>`)}</tr>`)}</table></div>`;
}

// In order: code, bold, italics, a [link](url), a bare URL (without the punctuation after it).
const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\*(\S(?:[^*]*\S)?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]*[^\s<>).,;:!?])/g;

function inline(text: string): Html[] {
  const out: Html[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    const [all, code, bold, italic, label, url, bare] = m;
    out.push(html`${text.slice(at, m.index)}`);
    at = m.index + all.length;
    if (code) out.push(html`<code>${code}</code>`);
    else if (bold) out.push(html`<b>${inline(bold)}</b>`);
    else if (italic) out.push(html`<i>${inline(italic)}</i>`);
    else if (url) out.push(html`<a href="${url}" target="_blank" rel="noopener">${inline(label)}</a>`);
    else out.push(html`<a href="${bare}" target="_blank" rel="noopener">${bare}</a>`);
  }
  out.push(html`${text.slice(at)}`);
  return out;
}
