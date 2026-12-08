import { hiddenTiles, isFairWorld } from './core/fair';
import { keeperSightTiles, playerInLampSight } from './core/keeper';
import { CAMPAIGN, LEVELS_PER_TIER, type LevelSpec, TIERS, campaignIndex, specAt, tierOf } from './core/levels';
import { DEFAULT_TERRAIN, generateTerrain } from './core/terrain';
import { type World, createWorld } from './core/world';
import { bestStars, unlocked } from './progress';
import { drawLevelMap } from './render/levelMap';
import type { LevelViewer } from './render/levelViewer';
import { paletteFor } from './render/palettes';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const MAP_PX = 132;
/** Codes per page in the explorer. */
const PAGE = 20;
/** The explorer gives up looking for fair codes after this many. */
const SCAN_LIMIT = 600;

export const tierLabel = (t: number) => `${ROMAN[t] ?? t + 1} · ${TIERS[t].name}`;

/** What a tier asks of the player, in a few words. */
export function tierSummary(t: number): string {
  const o = TIERS[t].options;
  const lamps = o.relayLamps ? ` · ${o.relayLamps} Relay beam${o.relayLamps > 1 ? 's' : ''}` : '';
  return `${o.relays} Relays${lamps} · reach ${o.relayReach} · beam ×${o.beamScale} · drain ×${o.drainScale} · Moths ×${o.hatchScale}`;
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

const worldFor = (spec: LevelSpec): World =>
  createWorld(generateTerrain({ ...DEFAULT_TERRAIN, seed: spec.code }), spec.code, spec.options);

/** Draws each pending map a few at a time, so opening the browser never freezes the page. */
class MapQueue {
  private jobs: (() => void)[] = [];
  private running = false;

  add(job: () => void): void {
    this.jobs.push(job);
    if (!this.running) this.run();
  }

  clear(): void {
    this.jobs = [];
  }

  private run(): void {
    this.running = true;
    const started = performance.now();
    while (this.jobs.length && performance.now() - started < 12) this.jobs.shift()!();
    if (this.jobs.length) requestAnimationFrame(() => this.run());
    else this.running = false;
  }
}

type View = 'campaign' | 'explore';

/**
 * The level browser: every campaign level as a map from above, by tier, with its stars;
 * click one you have unlocked to play it. In dev builds an explorer tab flips through any
 * level codes with their fairness numbers, to help pick campaign levels.
 */
export class LevelBrowser {
  private view: View = 'campaign';
  private sight = false;
  private exploreFrom = 1;
  private exploreTier = 2;
  private fairOnly = true;
  private readonly queue = new MapQueue();
  /** Dev-only 3D viewer, loaded on first use. */
  private viewer: LevelViewer | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
    /** The level being played, highlighted. */
    private readonly current: () => number,
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(): void {
    this.el.style.display = 'flex';
    this.render();
  }

  hide(): void {
    this.queue.clear();
    this.viewer?.hide();
    this.el.style.display = 'none';
  }

  /** Esc: closes the 3D viewer if it is open, else the browser. */
  escape(): void {
    if (this.viewer?.open) this.viewer.hide();
    else this.hide();
  }

  /** Opens a level in the dev 3D viewer. */
  private async view3d(spec: LevelSpec, label: string): Promise<void> {
    if (!import.meta.env.DEV) return;
    if (!this.viewer) {
      const { LevelViewer } = await import('./render/levelViewer');
      this.viewer = new LevelViewer(document.getElementById('viewer3d')!, (s) => this.play(s));
    }
    this.viewer.show(spec, label);
  }

  /** In dev builds, a card with a 3D button under it; otherwise the card alone. */
  private withDevButtons(card: HTMLElement, spec: LevelSpec, label: string, extra = ''): HTMLElement {
    if (!import.meta.env.DEV) return card;
    const wrap = document.createElement('div');
    wrap.className = 'excard';
    const buttons = document.createElement('div');
    buttons.innerHTML = `${extra}<button data-a="3d">3d</button>`;
    buttons.querySelector('[data-a="3d"]')!.addEventListener('click', () => void this.view3d(spec, label));
    wrap.append(card, buttons);
    return wrap;
  }

  private render(): void {
    this.queue.clear();
    const tabs = import.meta.env.DEV
      ? `<span class="tabs"><button data-view="campaign" class="${this.view === 'campaign' ? 'on' : ''}">campaign</button>` +
        `<button data-view="explore" class="${this.view === 'explore' ? 'on' : ''}">explore codes (dev)</button></span>`
      : '';
    this.el.innerHTML =
      '<div class="box">' +
      `<h2>Levels ${tabs}<button id="browser-close">close [Esc]</button></h2>` +
      '<p class="legend"><i class="k"></i> Keeper <i class="r"></i> Relay <i class="w"></i> your start <i class="m"></i> moss' +
      ` <label><input type="checkbox" id="browser-sight" ${this.sight ? 'checked' : ''}> Keeper’s sight</label></p>` +
      '<div id="browser-body"></div></div>';
    this.el.querySelector('#browser-close')!.addEventListener('click', () => this.hide());
    this.el.querySelector('#browser-sight')!.addEventListener('change', (e) => {
      this.sight = (e.target as HTMLInputElement).checked;
      this.render();
    });
    this.el.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach((b) =>
      b.addEventListener('click', () => {
        this.view = b.dataset.view as View;
        this.render();
      }),
    );
    const body = this.el.querySelector<HTMLElement>('#browser-body')!;
    if (this.view === 'explore' && import.meta.env.DEV) this.renderExplore(body);
    else this.renderCampaign(body);
  }

  private renderCampaign(body: HTMLElement): void {
    for (let t = 0; t * LEVELS_PER_TIER < CAMPAIGN.length; t++) {
      const section = document.createElement('section');
      section.innerHTML = `<h3>${tierLabel(t)} <span>levels ${t * LEVELS_PER_TIER + 1}–${Math.min(CAMPAIGN.length, (t + 1) * LEVELS_PER_TIER)} · ${tierSummary(t)}</span></h3>`;
      const grid = document.createElement('div');
      grid.className = 'cards';
      CAMPAIGN.slice(t * LEVELS_PER_TIER, (t + 1) * LEVELS_PER_TIER).forEach((spec, j) => {
        const i = t * LEVELS_PER_TIER + j;
        const open = unlocked(i);
        const card = this.card(spec, `<b>${i + 1}</b><span class="stars">${open ? stars(bestStars(spec.code)) : 'locked'}</span>`);
        card.classList.toggle('locked', !open);
        card.classList.toggle('current', spec.code === this.current());
        card.title = open ? `level ${i + 1} · code ${spec.code}: play` : `level ${i + 1}: win level ${i} to unlock`;
        if (open) card.addEventListener('click', () => this.play(spec));
        else card.disabled = true;
        grid.appendChild(this.withDevButtons(card, spec, `level ${i + 1} · code ${spec.code} · tier ${tierLabel(t)}`));
      });
      section.appendChild(grid);
      body.appendChild(section);
    }
  }

  private renderExplore(body: HTMLElement): void {
    const tierOptions = TIERS.map((_, t) => `<option value="${t}" ${t === this.exploreTier ? 'selected' : ''}>${tierLabel(t)}</option>`).join('');
    body.innerHTML =
      '<form class="explore">' +
      `<label>from code <input id="ex-from" inputmode="numeric" size="7" value="${this.exploreFrom}"></label> ` +
      `<label>tier <select id="ex-tier">${tierOptions}</select></label> ` +
      `<label><input type="checkbox" id="ex-fair" ${this.fairOnly ? 'checked' : ''}> fair only</label> ` +
      '<button type="button" id="ex-prev">◀ prev</button> <button type="submit">go</button> <button type="button" id="ex-next">next ▶</button>' +
      `</form><p class="note">${tierSummary(this.exploreTier)} · fair: every Relay placed, start hidden, 20+ hidden tiles · “bot” runs the playtest bot (a few seconds)</p>`;
    const read = () => {
      this.exploreFrom = Math.max(1, Number(body.querySelector<HTMLInputElement>('#ex-from')!.value) || 1);
      this.exploreTier = Number(body.querySelector<HTMLSelectElement>('#ex-tier')!.value);
      this.fairOnly = body.querySelector<HTMLInputElement>('#ex-fair')!.checked;
    };
    body.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      read();
      this.render();
    });
    body.querySelector('#ex-tier')!.addEventListener('change', () => (read(), this.render()));
    body.querySelector('#ex-fair')!.addEventListener('change', () => (read(), this.render()));
    body.querySelector('#ex-next')!.addEventListener('click', () => {
      read();
      this.exploreFrom = this.lastShown + 1;
      this.render();
    });
    body.querySelector('#ex-prev')!.addEventListener('click', () => {
      read();
      this.exploreFrom = Math.max(1, this.exploreFrom - PAGE);
      this.render();
    });

    const grid = document.createElement('div');
    grid.className = 'cards explore';
    body.appendChild(grid);
    // Fairness needs the world, which is the slow part: check and draw as the queue runs.
    let shown = 0;
    let code = this.exploreFrom;
    this.lastShown = code + PAGE - 1;
    const next = () => {
      if (shown >= PAGE || code - this.exploreFrom >= SCAN_LIMIT) return;
      const spec = specAt(code, this.exploreTier);
      const world = worldFor(spec);
      const fair = isFairWorld(world, spec.relays);
      if (fair || !this.fairOnly) {
        grid.appendChild(this.exploreCard(spec, world, fair));
        shown++;
        this.lastShown = code;
      }
      code++;
      this.queue.add(next);
    };
    this.queue.add(next);
  }

  private lastShown = 0;

  private exploreCard(spec: LevelSpec, world: World, fair: boolean): HTMLElement {
    const ci = campaignIndex(spec.code);
    const peak = Math.max(...world.terrain.heights);
    const info =
      `<b>${spec.code}</b><span class="${fair ? 'ok' : 'bad'}">${fair ? 'fair' : 'unfair'}</span>` +
      `<small>hidden ${hiddenTiles(world)} · start ${playerInLampSight(world) ? 'seen' : 'hidden'}<br>` +
      `Relays ${world.relays.length}/${spec.relays} · peak ${peak}` +
      (ci >= 0 ? `<br>campaign ${ci + 1} (tier ${ROMAN[tierOf(ci)]})` : '') +
      '</small><span class="bot"></span>';
    const card = this.card(spec, info, world);
    const wrap = this.withDevButtons(card, spec, `code ${spec.code} · tier ${tierLabel(this.exploreTier)}`, '<button data-a="play">play</button> <button data-a="bot">bot</button> ');
    const buttons = wrap.querySelector(':scope > div')!;
    buttons.querySelector('[data-a=play]')!.addEventListener('click', () => this.play(spec));
    buttons.querySelector('[data-a=bot]')!.addEventListener('click', (e) => {
      const out = card.querySelector<HTMLElement>('.bot')!;
      out.textContent = 'bot running…';
      (e.target as HTMLButtonElement).disabled = true;
      // Let the page paint before the bot blocks it for a few seconds.
      setTimeout(async () => {
        // Dev only: the bot stays out of the production build.
        if (!import.meta.env.DEV) return;
        const { solveLevel, playLevel } = await import('../scripts/solver');
        const plan = solveLevel(spec.code, spec.options);
        const run = playLevel(spec.code, spec.options, 3);
        out.textContent =
          `plan ${plan.won ? `✓ ${plan.climbs.length} climbs, ${plan.energyLeft} left` : `✗ ${plan.stuck ?? ''}`} · ` +
          `real ${run.won ? `✓ ${run.seconds}s, ${run.energyLeft} left` : run.lost ? '✗ died' : '✗ stuck'}`;
        out.className = `bot ${plan.won && run.won ? 'ok' : 'bad'}`;
      }, 30);
    });
    card.addEventListener('click', () => this.play(spec));
    return wrap;
  }

  /** A card with the level's map (drawn later, by the queue) and a caption. */
  private card(spec: LevelSpec, caption: string, world?: World): HTMLButtonElement {
    const card = document.createElement('button');
    card.className = 'card';
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = MAP_PX * Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = canvas.style.height = `${MAP_PX}px`;
    const cap = document.createElement('div');
    cap.className = 'cap';
    cap.innerHTML = caption;
    card.append(canvas, cap);
    const draw = () => {
      const w = world ?? worldFor(spec);
      drawLevelMap(canvas, w, paletteFor(spec.code), { sight: this.sight ? keeperSightTiles(w) : undefined });
    };
    if (world) draw();
    else this.queue.add(draw);
    return card;
  }
}
