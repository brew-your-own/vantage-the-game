import { CAMPAIGN } from '../core/levels';
import { type LevelStats, type Run, allRuns, exportData, importLog, starsInFile, summarize } from '../storage/playLog';
import { allBest, mergeBest, totalStars } from '../storage/progress';
import { VERSION } from '../version';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
/** Recent attempts listed under the table. */
const RECENT = 15;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const hours = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`);
/** Stars out of 3; clamped, so an odd value from a loaded log can't break the screen. */
const stars = (n: number) => {
  const k = Math.max(0, Math.min(3, Math.floor(n) || 0));
  return '★'.repeat(k) + '☆'.repeat(3 - k);
};
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const or = (x: number | null, f: (x: number) => string) => (x === null ? '—' : f(x));
const escape = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const levelName = (campaign: number | null, code: string) => (campaign ? `${campaign}` : `code ${escape(code)}`);

/**
 * High scores and stats: every level played, with its attempts, wins, losses, best stars,
 * times and energy, the latest attempts, and a download of the whole play log as JSON.
 */
export class StatsScreen {
  /** The outcome of the last upload, shown under the title. */
  private message: { text: string; bad: boolean } | null = null;

  constructor(
    private readonly el: HTMLElement,
    /** Plays a level by its campaign code (only offered for campaign levels). */
    private readonly playCampaign: (code: number) => void,
    /** Stars changed (a loaded log raised some): the menu behind shows them. */
    private readonly onStars: () => void = () => {},
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(): void {
    this.message = null;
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
    this.el.innerHTML =
      '<div class="box">' +
      '<h2>High scores &amp; stats <button id="stats-download" title="the play log as JSON: every attempt, per-level stats, and the tiers and campaign">download data (JSON)</button>' +
      '<button id="stats-upload" title="add the attempts of a downloaded play log (from another browser, or production) to this one">load data (JSON)</button>' +
      '<input type="file" id="stats-file" accept=".json,application/json" hidden>' +
      '<button id="stats-close">close [Esc]</button></h2>' +
      (this.message ? `<p class="${this.message.bad ? 'bad' : 'ok'}">${escape(this.message.text)}</p>` : '') +
      `<p class="totals"><b>${totalStars()}</b> / ${CAMPAIGN.length * 3} stars · <b>${campaignDone}</b> / ${CAMPAIGN.length} campaign levels won · ` +
      `<b>${runs.length}</b> attempts: ${won} won, ${lost} lost, ${runs.length - won - lost} left · ${hours(time)} played</p>` +
      (levels.length ? this.table(levels) : '<p class="note">No levels played yet.</p>') +
      (runs.length ? this.recent(runs) : '') +
      '<p class="note">Kept in this browser only. Attempts are logged from v1.6.2 on: stars won earlier show, with no attempts. ' +
      'A level left with nothing done in its first seconds isn’t counted. Loading a downloaded log adds its attempts here, and its stars where they beat yours.</p>' +
      '</div>';
    this.el.querySelector('#stats-close')!.addEventListener('click', () => this.hide());
    this.el.querySelector('#stats-download')!.addEventListener('click', () => this.download());
    const file = this.el.querySelector<HTMLInputElement>('#stats-file')!;
    this.el.querySelector('#stats-upload')!.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (f) void this.upload(f);
    });
    this.el.querySelectorAll<HTMLButtonElement>('button[data-play]').forEach((b) =>
      b.addEventListener('click', () => {
        this.hide();
        this.playCampaign(Number(b.dataset.play));
      }),
    );
  }

  private table(levels: LevelStats[]): string {
    const head =
      '<tr><th>level</th><th>tier</th><th>best</th><th title="attempts">tries</th><th>won</th><th title="lost to a beam / to Moths">lost</th>' +
      '<th title="left the level before the end">left</th><th title="won / (won + lost)">win rate</th>' +
      '<th title="attempts until the first win">1st win</th><th title="fastest win / par">best time</th>' +
      '<th title="most energy left on a win">best energy</th><th title="mean energy lost per attempt to beams / to Moths">lost to beam / moth</th>' +
      '<th>played</th><th></th></tr>';
    const rows = levels
      .map((l) => {
        const lost = l.lost ? `${l.lost} <small>(${l.lostToBeam}/${l.lostToMoth})</small>` : '0';
        const time = or(l.bestTime, (t) => `<span class="${t <= l.par ? 'ok' : ''}">${clock(t)}</span> <small>/ ${clock(l.par)}</small>`);
        const play = l.campaign ? `<button data-play="${l.code}" title="play level ${l.campaign}">play</button>` : '';
        return (
          `<tr><td>${levelName(l.campaign, l.code)}</td><td>${ROMAN[l.tier - 1] ?? l.tier}</td>` +
          `<td class="stars">${stars(l.bestStars)}</td><td>${l.tries}</td><td>${l.won}</td><td>${lost}</td><td>${l.quit}</td>` +
          `<td>${pct(l.winRate)}</td><td>${or(l.triesToFirstWin, String)}</td><td>${time}</td>` +
          `<td>${or(l.bestEnergy, String)}</td><td>${l.tries ? `${l.meanBurned.toFixed(1)} / ${l.meanLeeched.toFixed(1)}` : '—'}</td>` +
          `<td>${l.tries ? clock(l.totalTime) : '—'}</td><td>${play}</td></tr>`
        );
      })
      .join('');
    return `<div class="scroll"><table>${head}${rows}</table></div>`;
  }

  private recent(runs: readonly Run[]): string {
    const rows = runs
      .slice(-RECENT)
      .reverse()
      .map((r) => {
        const when = new Date(r.started).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
        const how =
          r.outcome === 'won'
            ? `<span class="stars">${stars(r.stars)}</span>`
            : r.outcome === 'lost'
              ? `<span class="bad">lost to ${r.cause === 'moth' ? 'Moths' : 'a beam'}</span>`
              : '<span class="note">left</span>';
        return (
          `<tr><td>${when}</td><td>${levelName(r.campaign, r.code)}</td><td>${how}</td><td>${clock(r.time)}</td>` +
          `<td>${r.relaysDrained}/${r.relays} Relays</td><td>${r.energyEnd} energy</td></tr>`
        );
      })
      .join('');
    return `<h3>Latest attempts</h3><div class="scroll"><table class="recent">${rows}</table></div>`;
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
          text: `${file.name}: ${r.added} attempt${r.added === 1 ? '' : 's'} added` +
            (r.skipped ? `, ${r.skipped} already here or unreadable` : '') + ` · ${r.total} in all · ` +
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
