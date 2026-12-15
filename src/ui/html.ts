/**
 * Building pages from strings, safely: everything inserted into an `html` template is
 * escaped unless it is itself markup built by `html` (or marked trusted with `trusted`).
 * `setHtml` is the one place a page's markup is set (tests/html.test.ts checks no other
 * code assigns innerHTML), so text from outside (a play log, a level code, a key name) can
 * only ever show as text.
 */

/** Markup that is safe to put on the page. */
export class Html {
  constructor(readonly markup: string) {}
  toString(): string {
    return this.markup;
  }
}

/** A value an `html` template accepts: text (escaped), markup, nothing, or a list of these. */
export type HtmlValue = Html | string | number | boolean | null | undefined | readonly HtmlValue[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text made safe to put in markup, in an element or in a quoted attribute. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

function insert(value: HtmlValue): string {
  if (value instanceof Html) return value.markup;
  if (Array.isArray(value)) return value.map(insert).join('');
  // Nothing (or false, from `cond && html…`) shows nothing; true is a mistake, shown as text.
  if (value === null || value === undefined || value === false) return '';
  return escapeHtml(String(value));
}

/** A template of markup: `html\`<b>${name}</b>\`` escapes `name`, but keeps markup from another `html`. */
export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): Html {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += insert(values[i]) + strings[i + 1];
  return new Html(out);
}

/** Markup written in the code itself (an icon's SVG path), to insert as it is. Never for text from outside. */
export function trusted(markup: string): Html {
  return new Html(markup);
}

/** Puts markup in an element. */
export function setHtml(el: Element, content: Html): void {
  el.innerHTML = content.markup;
}
