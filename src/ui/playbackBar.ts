import { SIM_DT } from '../core/sim';
import type { Playback } from '../game/playback';
import type { Run } from '../storage/playLog';
import { find } from './dom';
import { type Html, html, setHtml } from './html';
import { clockText } from './hud';

/** Playback speeds, times the game's. */
export const SPEEDS = [1, 2, 4, 8] as const;

/** How the attempt ended, in a few words. */
export function endingText(run: Run): string {
  if (run.outcome === 'won') return `won ${'★'.repeat(run.stars)}${'☆'.repeat(3 - run.stars)}`;
  return run.outcome === 'lost' ? `lost to ${run.cause === 'moth' ? 'Moths' : 'a beam'}` : 'left';
}

/** What the bar's buttons and timeline do (main.ts). */
export interface PlaybackBarHost {
  toggle(): void;
  /** Jump to a moment, in simulation steps. */
  seek(steps: number): void;
  speed(): void;
  view(): void;
  follow(): void;
  close(): void;
}

export interface PlaybackBarState {
  playing: boolean;
  speed: number;
  mode: 'first-person' | 'orbit';
  /** The orbit view moves with the Wisp. */
  follow: boolean;
}

/** The bar's markup: what is playing, the buttons, and the timeline with a mark where each Relay was drained. */
export function playbackBarHtml(run: Run, total: number, orbitKey: string): Html {
  const name = run.campaign ? `level ${run.campaign}` : `code ${run.code}`;
  const when = new Date(run.started).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const marks = run.relayTimes
    .filter((t) => Number.isFinite(t))
    .map((t) => html`<i style="left: ${Math.min(100, (100 * t) / Math.max(SIM_DT, total * SIM_DT)).toFixed(2)}%"></i>`);
  return html`<div class="head"><b>PLAYBACK</b> <span>${name} · ${endingText(run)} · ${when}</span> <span class="state"></span>
      <button data-a="close">close [Esc]</button></div>
    <div class="line"><input type="range" min="0" max="${total}" step="1" value="0" aria-label="moment of the attempt"><div class="marks" title="a Relay drained">${marks}</div></div>
    <div class="foot"><button data-a="toggle" title="[Space]"></button> <span class="time"></span>
      <button data-a="speed" title="[+] faster, [-] slower"></button>
      <button data-a="view" title="[${orbitKey}]"></button>
      <button data-a="follow" title="[C] the camera moves with the Wisp"></button>
      <span class="keys">[Space] play/pause · [,] [.] 5 s back/on · drag to turn, scroll to zoom</span></div>`;
}

/** The controls at the bottom of the screen while an attempt plays back. */
export class PlaybackBar {
  /** The timeline is being dragged: it leads, the playback follows. */
  private dragging = false;

  constructor(
    private readonly el: HTMLElement,
    private readonly host: PlaybackBarHost,
  ) {}

  show(run: Run, total: number, orbitKey: string): void {
    this.dragging = false;
    setHtml(this.el, playbackBarHtml(run, total, orbitKey));
    document.body.classList.add('playback');
    for (const a of ['toggle', 'speed', 'view', 'follow', 'close'] as const) {
      const b = find(this.el, `[data-a=${a}]`);
      b.addEventListener('click', () => {
        // Not left focused: Space would press it again.
        b.blur();
        this.host[a]();
      });
    }
    const line = find<HTMLInputElement>(this.el, 'input');
    line.addEventListener('input', () => {
      this.dragging = true;
      this.host.seek(Number(line.value));
    });
    line.addEventListener('change', () => {
      this.dragging = false;
      line.blur();
    });
  }

  hide(): void {
    document.body.classList.remove('playback');
    setHtml(this.el, html``);
  }

  /** Every frame: the moment on screen, and what the buttons will do. */
  update(p: Playback, s: PlaybackBarState): void {
    const text = (selector: string, value: string) => {
      const el = find(this.el, selector);
      if (el.textContent !== value) el.textContent = value;
    };
    if (!this.dragging) find<HTMLInputElement>(this.el, 'input').value = String(p.steps);
    text('.time', `${clockText(p.steps * SIM_DT)} / ${clockText(p.total * SIM_DT)}`);
    text('[data-a=toggle]', s.playing ? 'pause' : p.over ? 'play again' : 'play');
    text('[data-a=speed]', `speed ×${s.speed}`);
    text('[data-a=view]', s.mode === 'orbit' ? 'view: from above' : 'view: the Wisp’s eyes');
    text('[data-a=follow]', `follow the Wisp: ${s.follow ? 'on' : 'off'}`);
    find<HTMLButtonElement>(this.el, '[data-a=follow]').disabled = s.mode !== 'orbit';
    text('.state', p.refused ? `stopped: the rules have changed since ${p.run.build || 'this attempt'} (${p.refused})` : '');
  }
}
