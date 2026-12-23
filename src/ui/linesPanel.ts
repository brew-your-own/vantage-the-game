import { TAUNTS, TRIGGER_NOTES, type Line, type TauntTrigger } from '../audio/taunts';
import { type KeeperVoice, anyRecording, hasRecording } from '../audio/voice';
import { html, setHtml } from './html';
import { find } from './dom';

/**
 * Settings panel listing every line the Keeper says, grouped by game moment: whether each
 * has a recording (voice/<id>.mp3) or falls back to speech synthesis, and a button to play it.
 */
export class LinesPanel {
  constructor(
    private readonly el: HTMLElement,
    private readonly voice: KeeperVoice,
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(): void {
    const all: Line[] = Object.values(TAUNTS).flat();
    const recorded = all.filter((l) => hasRecording(l.id)).length;
    const tts = this.voice.voiceName ? `speech synthesis (${this.voice.voiceName})` : 'speech synthesis (no local voice: silent)';
    const groups = (Object.keys(TAUNTS) as TauntTrigger[]).map((t) => {
      const rows = TAUNTS[t].map((l) => {
        const rec = hasRecording(l.id);
        return html`<tr><td><button data-id="${l.id}" title="play">▶</button></td>
          <td class="text">${l.text}<br><span class="file">voice/${l.id}.mp3</span></td>
          <td><span class="${rec ? 'rec' : 'tts'}">${rec ? 'mp3' : 'TTS'}</span></td></tr>`;
      });
      return html`<h3>${t} <span>when ${TRIGGER_NOTES[t]}</span></h3><table>${rows}</table>`;
    });
    const credit =
      anyRecording &&
      html`<p class="credit">Recorded lines generated with <a href="https://elevenlabs.io" target="_blank" rel="noopener">elevenlabs.io</a>
        (voice “Victor”, ElevenLabs free plan).</p>`;
    setHtml(
      this.el,
      html`<div class="box">
        <h2>The Keeper’s lines <button id="lines-close">close [Esc]</button></h2>
        <p>${recorded} of ${all.length} recorded · the others use ${tts}</p>
        ${credit}${groups}
      </div>`,
    );
    this.el.style.display = 'flex';
    find(this.el, '#lines-close').addEventListener('click', () => this.hide());
    const byId = new Map(all.map((l) => [l.id, l]));
    this.el.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) =>
      b.addEventListener('click', () => {
        const line = byId.get(b.dataset.id ?? '');
        if (line) this.voice.preview(line);
      }),
    );
  }

  hide(): void {
    this.voice.stop();
    this.el.style.display = 'none';
  }
}
