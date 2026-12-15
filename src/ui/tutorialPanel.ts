import { type KeyName, STEPS } from '../game/tutorial';
import { html, setHtml } from './html';

/** Shows tutorial step `step` in `el` (its number, title and text, with the player's keys), or hides it for null. */
export function renderTutorialPanel(el: HTMLElement, step: number | null, key: KeyName): void {
  el.style.display = step === null ? 'none' : 'block';
  if (step === null) return;
  const s = STEPS[step];
  setHtml(el, html`<span class="step">tutorial ${step + 1}/${STEPS.length}</span><b>${s.title}</b><br>${s.text(key)}`);
}
