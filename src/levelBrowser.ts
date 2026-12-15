import { hiddenTiles, isFairWorld } from './core/fair';
import { keeperSightTiles, playerInLampSight } from './core/keeper';
import { CAMPAIGN, LEVELS_PER_TIER, type LevelSpec, TIERS, buildWorld, campaignIndex, specAt, tierOf } from './core/levels';
import type { World } from './core/world';
import { bestStars, unlocked } from './progress';
import { drawLevelMap } from './render/levelMap';
import { paletteFor } from './render/palettes';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const MAP_PX = 132;
/** Codes per page in the explorer. */
const PAGE = 20;

export const tierLabel = (t: number) => `${ROMAN[t] ?? t + 1} · ${TIERS[t].name}`;

/** What a tier asks of the player, in a few words. */
export function tierSummary(t: number): string {
  const o = TIERS[t].options;
  const lamps = o.relayLamps ? ` · ${o.relayLamps} Relay beam${o.relayLamps > 1 ? 's' : ''}${o.relayLampsHold ? ' that hold you' : ''}` : '';
  const hunt = o.searchTime ? ` · the Keeper hunts (${o.searchTime}s search)` : '';
  return `${o.relays} Relays${lamps} · reach ${o.relayReach} · beam ×${o.beamScale} · drain ×${o.drainScale} · Moths ×${o.hatchScale}${hunt}`;
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);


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
 * The level browser: every campaign level as a map from above, by tier, with its code and
 * stars; click one you have unlocked to play it, or open it in the level maker. In dev builds
 * an explorer tab flips through any level codes with their fairness numbers, to help pick
 * campaign levels.
 */
export class LevelBrowser {
  private view: View = 'campaign';
  private sight = false;
  private exploreFrom = 1;
  private exploreTier = 2;
  private readonly queue = new MapQueue();

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
    /** The level being played, highlighted. */
    private readonly current: () => number,
    /** Opens a level in the level maker, over the browser. */
    private readonly openMaker: (spec: LevelSpec) => void,
    /** Plays the flyover into a tier (1 and up), then its first level. */
    private readonly previewTier: (tier: number) => void = () => {},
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
    this.el.style.display = 'none';
  }

  /** A card with buttons under it: `extra` ones (dev explorer), then one opening it in the level maker. */
  private withButtons(card: HTMLElement, spec: LevelSpec, extra = ''): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'excard';
    const buttons = document.createElement('div');
    buttons.innerHTML = `${extra}<button data-a="maker" title="look it over in the level maker: map, 3D, numbers">level maker</button>`;
    buttons.querySelector('[data-a="maker"]')!.addEventListener('click', () => this.openMaker(spec));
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
      const preview =
        t > 0 && unlocked(t * LEVELS_PER_TIER)
          ? ` <button data-preview="${t}" title="fly over the tier’s first level: what changes, shown on the land">▶ tier preview</button>`
          : '';
      section.innerHTML = `<h3>${tierLabel(t)} <span>levels ${t * LEVELS_PER_TIER + 1}–${Math.min(CAMPAIGN.length, (t + 1) * LEVELS_PER_TIER)} · ${tierSummary(t)}</span>${preview}</h3>`;
      section.querySelector('[data-preview]')?.addEventListener('click', () => this.previewTier(t));
      const grid = document.createElement('div');
      grid.className = 'cards';
      CAMPAIGN.slice(t * LEVELS_PER_TIER, (t + 1) * LEVELS_PER_TIER).forEach((spec, j) => {
        const i = t * LEVELS_PER_TIER + j;
        const open = unlocked(i);
        const card = this.card(
          spec,
          `<b>${i + 1}</b><span class="stars">${open ? stars(bestStars(spec.code)) : 'locked'}</span><span class="code">code ${spec.code}</span>`,
        );
        card.classList.toggle('locked', !open);
        card.classList.toggle('current', spec.code === this.current());
        card.title = open ? `level ${i + 1} · code ${spec.code}: play` : `level ${i + 1}: win level ${i} to unlock`;
        if (open) card.addEventListener('click', () => this.play(spec));
        else card.disabled = true;
        grid.appendChild(this.withButtons(card, spec));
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
      '<button type="button" id="ex-prev">◀ prev</button> <button type="submit">go</button> <button type="button" id="ex-next">next ▶</button>' +
      `</form><p class="note">${tierSummary(this.exploreTier)} · fair: every Relay placed, start hidden, 20+ hidden tiles</p>`;
    const read = () => {
      this.exploreFrom = Math.max(1, Number(body.querySelector<HTMLInputElement>('#ex-from')!.value) || 1);
      this.exploreTier = Number(body.querySelector<HTMLSelectElement>('#ex-tier')!.value);
    };
    body.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      read();
      this.render();
    });
    body.querySelector('#ex-tier')!.addEventListener('change', () => (read(), this.render()));
    body.querySelector('#ex-next')!.addEventListener('click', () => {
      read();
      this.exploreFrom += PAGE;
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
    // Fairness needs the world, which is the slow part: build, check and draw as the queue runs.
    for (let code = this.exploreFrom; code < this.exploreFrom + PAGE; code++) {
      this.queue.add(() => {
        const spec = specAt(code, this.exploreTier);
        const world = buildWorld(spec);
        grid.appendChild(this.exploreCard(spec, world, isFairWorld(world, spec.options.relays)));
      });
    }
  }

  private exploreCard(spec: LevelSpec, world: World, fair: boolean): HTMLElement {
    const ci = campaignIndex(spec.code);
    const peak = Math.max(...world.terrain.heights);
    const info =
      `<b>${spec.code}</b><span class="${fair ? 'ok' : 'bad'}">${fair ? 'fair' : 'unfair'}</span>` +
      `<small>hidden ${hiddenTiles(world)} · start ${playerInLampSight(world) ? 'seen' : 'hidden'}<br>` +
      `Relays ${world.relays.length}/${spec.options.relays} · peak ${peak}` +
      (ci >= 0 ? `<br>campaign ${ci + 1} (tier ${ROMAN[tierOf(ci)]})` : '') +
      '</small>';
    const card = this.card(spec, info, world);
    const wrap = this.withButtons(card, spec, '<button data-a="play">play</button> ');
    wrap.querySelector('[data-a=play]')!.addEventListener('click', () => this.play(spec));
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
      const w = world ?? buildWorld(spec);
      drawLevelMap(canvas, w, paletteFor(spec.code, spec.dials?.p), { sight: this.sight ? keeperSightTiles(w) : undefined });
    };
    if (world) draw();
    else this.queue.add(draw);
    return card;
  }
}
