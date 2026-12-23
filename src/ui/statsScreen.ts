import { CAMPAIGN, FREE_TIER, type LevelSpec, specFromText } from '../core/levels';
import { type LevelStats, type Run, allRuns, exportData, importLog, starsInFile, summarize } from '../storage/playLog';
import { allBest, mergeBest, topTier, totalStars } from '../storage/progress';
import { VERSION } from '../version';
import { bestPlayback, canPlayBack } from '../game/playback';
import { type Html, html, setHtml } from './html';
import { find } from './dom';
import { tierLabel } from './tiers';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
/** Recent attempts listed under the table, and how many more each "show more" adds. */
const RECENT = 15;
const MORE = 50;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const hours = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`);
/** Stars out of 3; clamped, so an odd value from a loaded log can't break the screen. */
const stars = (n: number) => {
  const k = Math.max(0, Math.min(3, Math.floor(n) || 0));
  return '★'.repeat(k) + '☆'.repeat(3 - k);
};
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const or = <T>(x: number | null, f: (x: number) => T) => (x === null ? '—' : f(x));
/**
 * A campaign level by its number, any other by its code, which opens it in the level maker
 * (a loaded log's code that doesn't read as a level shows as it is).
 */
export function levelName(campaign: number | null, code: string): Html {
  if (campaign) return html`${campaign}`;
  if (!specFromText(code)) return html`code ${code}`;
  return html`code <button class="link" data-maker="${code}" title="open it in the level maker">${code}</button>`;
}

/**
 * A level's play button. As in the level browser, one outside the campaign waits for its tier
 * (`top` is the highest open), and a code that doesn't read as a level has no button.
 */
export function playButton(l: Pick<LevelStats, 'campaign' | 'code'>, top: number): Html | null {
  if (l.campaign) return html`<button data-play="${l.code}" title="play level ${l.campaign}">play</button>`;
  const spec = specFromText(l.code);
  if (!spec) return null;
  const tier = spec.tier ?? FREE_TIER;
  if (tier > top) return html`<button disabled title="unlock tier ${tierLabel(tier)} in the campaign to play it">play</button>`;
  return html`<button data-play="${l.code}" title="play code ${l.code}">play</button>`;
}

/** A button to watch an attempt (`index`: its place in the log), if it can be played back. */
function playbackButton(run: Run | null, index: number, title: string): Html | null {
  if (!run || !canPlayBack(run)) return null;
  return html`<button data-playback="${index}" title="${title}">playback</button>`;
}

/**
 * High scores and stats: every level played, with its attempts, wins, losses, best stars,
 * times and energy, the latest attempts, and a download of the whole play log as JSON.
 */
export class StatsScreen {
  /** The outcome of the last upload, shown under the title. */
  private message: { text: string; bad: boolean } | null = null;
  /** Latest attempts listed. */
  private listed = RECENT;

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
    /** Stars changed (a loaded log raised some): the menu behind shows them. */
    private readonly onStars: () => void,
    /** Opens a level in the level maker, over this screen. */
    private readonly openMaker: (spec: LevelSpec) => void,
    /** Plays a logged attempt back. */
    private readonly playBack: (run: Run) => void,
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(): void {
    this.message = null;
    this.listed = RECENT;
    this.el.style.display = 'flex';
    this.render();
  }

  hide(): void {
    this.el.style.display = 'none';
  }

  private render(): void {
    const runs = allRuns();
    const levels = summarize(runs, allBest());
    const won = runs.filter((r) => r.outcome === 'won').length;
    const lost = runs.filter((r) => r.outcome === 'lost').length;
    const time = runs.reduce((a, r) => a + r.time, 0);
    const campaignDone = CAMPAIGN.filter((s) => (allBest()[String(s.code)] ?? 0) > 0).length;
    const message = this.message && html`<p class="${this.message.bad ? 'bad' : 'ok'}">${this.message.text}</p>`;
    setHtml(
      this.el,
      html`<div class="box">
        <h2>High scores &amp; stats <button id="stats-download" title="the play log as JSON: every attempt, per-level stats, and the tiers and campaign">download data (JSON)</button><button id="stats-upload" title="add the attempts of a downloaded play log (from another browser, or production) to this one">load data (JSON)</button><input type="file" id="stats-file" accept=".json,application/json" hidden><button id="stats-close">close [Esc]</button></h2>
        ${message}
        <p class="totals"><b>${totalStars()}</b> / ${CAMPAIGN.length * 3} stars · <b>${campaignDone}</b> / ${CAMPAIGN.length} campaign levels won ·
        <b>${runs.length}</b> attempts: ${won} won, ${lost} lost, ${runs.length - won - lost} left · ${hours(time)} played</p>
        ${levels.length ? this.table(levels, runs) : html`<p class="note">No levels played yet.</p>`}
        ${runs.length > 0 && this.recent(runs)}
        <p class="note">Kept in this browser only. Attempts are logged from v1.6.2 on: stars won earlier show, with no attempts.
        A level left with nothing done in its first seconds isn’t counted. Loading a downloaded log adds its attempts here, and its stars where they beat yours.
        Playback needs an attempt’s route: kept from v1.9.0 on, for the last 100 attempts and your best win on each level.</p>
      </div>`,
    );
    find(this.el, '#stats-close').addEventListener('click', () => this.hide());
    find(this.el, '#stats-download').addEventListener('click', () => this.download());
    this.el.querySelector('#stats-more')?.addEventListener('click', () => {
      this.listed += MORE;
      this.render();
    });
    this.el.querySelectorAll<HTMLButtonElement>('button[data-playback]').forEach((b) =>
      b.addEventListener('click', () => {
        const run = runs[Number(b.dataset.playback)];
        this.hide();
        this.playBack(run);
      }),
    );
    const file = find<HTMLInputElement>(this.el, '#stats-file');
    find(this.el, '#stats-upload').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (f) void this.upload(f);
    });
    this.el.querySelectorAll<HTMLButtonElement>('button[data-play]').forEach((b) =>
      b.addEventListener('click', () => {
        const spec = specFromText(b.dataset.play ?? '');
        if (!spec) return;
        this.hide();
        this.play(spec);
      }),
    );
    this.el.querySelectorAll<HTMLButtonElement>('button[data-maker]').forEach((b) =>
      b.addEventListener('click', () => {
        const spec = specFromText(b.dataset.maker ?? '');
        if (spec) this.openMaker(spec);
      }),
    );
  }

  private table(levels: LevelStats[], runs: readonly Run[]): Html {
    const head = html`<tr><th>level</th><th>tier</th><th>best</th><th title="attempts">tries</th><th>won</th><th title="lost to a beam / to Moths">lost</th>
      <th title="left the level before the end">left</th><th title="won / (won + lost)">win rate</th>
      <th title="attempts until the first win">1st win</th><th title="fastest win / par">best time</th>
      <th title="most energy left on a win">best energy</th><th title="mean energy lost per attempt to beams / to Moths">lost to beam / moth</th>
      <th>played</th><th></th></tr>`;
    const top = topTier();
    const rows = levels.map((l) => {
      const best = bestPlayback(runs, l.code);
      const lost = l.lost ? html`${l.lost} <small>(${l.lostToBeam}/${l.lostToMoth})</small>` : '0';
      const time = or(l.bestTime, (t) => html`<span class="${t <= l.par ? 'ok' : ''}">${clock(t)}</span> <small>/ ${clock(l.par)}</small>`);
      return html`<tr><td>${levelName(l.campaign, l.code)}</td><td>${ROMAN[l.tier - 1] ?? l.tier}</td>
        <td class="stars">${stars(l.bestStars)}</td><td>${l.tries}</td><td>${l.won}</td><td>${lost}</td><td>${l.quit}</td>
        <td>${pct(l.winRate)}</td><td>${or(l.triesToFirstWin, String)}</td><td>${time}</td>
        <td>${or(l.bestEnergy, String)}</td><td>${l.tries ? `${l.meanBurned.toFixed(1)} / ${l.meanLeeched.toFixed(1)}` : '—'}</td>
        <td>${l.tries ? clock(l.totalTime) : '—'}</td><td>${playButton(l, top)} ${playbackButton(best, best ? runs.indexOf(best) : -1, 'watch your best win')}</td></tr>`;
    });
    return html`<div class="scroll"><table>${head}${rows}</table></div>`;
  }

  private recent(runs: readonly Run[]): Html {
    const rows = runs
      .map((r, i) => ({ r, i }))
      .slice(-this.listed)
      .reverse()
      .map(({ r, i }) => {
        const when = new Date(r.started).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
        const how =
          r.outcome === 'won'
            ? html`<span class="stars">${stars(r.stars)}</span>`
            : r.outcome === 'lost'
              ? html`<span class="bad">lost to ${r.cause === 'moth' ? 'Moths' : 'a beam'}</span>`
              : html`<span class="note">left</span>`;
        return html`<tr><td>${when}</td><td>${levelName(r.campaign, r.code)}</td><td>${how}</td><td>${clock(r.time)}</td>
          <td>${r.relaysDrained}/${r.relays} Relays</td><td>${r.energyEnd} energy</td>
          <td>${playbackButton(r, i, 'watch this attempt')}</td></tr>`;
      });
    return html`<h3>Latest attempts</h3><div class="scroll"><table class="recent">${rows}</table></div>
      ${runs.length > this.listed && html`<p><button id="stats-more">show more</button></p>`}`;
  }

  private async upload(file: File): Promise<void> {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      data = null;
    }
    const r = importLog(data);
    const raised = r.ok ? mergeBest(starsInFile(data)) : 0;
    this.message = r.ok
      ? {
          text:
            `${file.name}: ${r.added} attempt${r.added === 1 ? '' : 's'} added` +
            (r.skipped ? `, ${r.skipped} already here or unreadable` : '') +
            ` · ${r.total} in all · ` +
            (raised ? `stars raised on ${raised} level${raised === 1 ? '' : 's'}` : 'no stars to add'),
          bad: false,
        }
      : { text: `${file.name}: ${r.reason}`, bad: true };
    if (raised) this.onStars();
    this.render();
  }

  private download(): void {
    const json = JSON.stringify(exportData(VERSION, allBest()), null, 1);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `vantage-play-log-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
