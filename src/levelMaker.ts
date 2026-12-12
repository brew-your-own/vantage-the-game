import { rateDifficulty } from './core/difficulty';
import { MIN_HIDDEN, hiddenTiles, isFairWorld, randomFairCode } from './core/fair';
import { keeperSightTiles, playerInLampSight } from './core/keeper';
import { CAMPAIGN, FREE_TIER, LEVELS_PER_TIER, type LevelSpec, TIERS, campaignIndex, specAt, tierOf } from './core/levels';
import { DEFAULT_TERRAIN, generateTerrain } from './core/terrain';
import { type World, createWorld } from './core/world';
import type { DifficultyReply, DifficultyRequest } from './difficultyWorker';
import { tierLabel, tierSummary } from './levelBrowser';
import { bestStars, unlocked } from './progress';
import { drawLevelMap } from './render/levelMap';
import type { LevelViewer } from './render/levelViewer';
import { paletteFor } from './render/palettes';

/** Size of the map from above, in CSS pixels. */
const MAP_PX = 260;

/** How a level code becomes a level (src/core/terrain.ts, level.ts, world.ts), for players. */
const HOW_IT_GROWS =
  '<details class="maker-how"><summary>how a level grows from its code</summary>' +
  '<p>The level code seeds a random number generator. The same code always builds the same level, ' +
  'so a code is all you need to share one.</p>' +
  '<ol>' +
  '<li><b>The land.</b> Smooth fractal noise (layers of soft random waves) is sampled at each of the island’s ' +
  `${3 * DEFAULT_TERRAIN.radius * (DEFAULT_TERRAIN.radius + 1) + 1} hex tiles. The code sets the noise’s pattern, ` +
  'how broad its hills are and how deep its valleys. Heights are cut into terraces ' +
  `0 to ${DEFAULT_TERRAIN.maxHeight}; a tile then joins the height most of its neighbours share, which widens flat ledges, ` +
  `and no step between neighbours is higher than ${DEFAULT_TERRAIN.maxStep}.</li>` +
  '<li><b>The Keeper</b> takes the highest tile near the middle of the island, so its beam sweeps land in every direction.</li>' +
  '<li><b>Your start</b> is a low tile, out of the Keeper’s sight when the land allows: the climb is part of the challenge.</li>' +
  '<li><b>Relays</b> go on the upper half of the land, at least 4 tiles from the Keeper and from your start, ' +
  'each as far from the others as it can be. From tier IV, one Relay carries a lamp of its own: the one whose beam ' +
  'would take away the least cover, and never one that would see your start.</li>' +
  '<li><b>Moss</b> is scattered at random over the land; the tier sets how thickly.</li>' +
  '<li><b>Look and sound.</b> The code also picks the island’s palette and its weather, and composes its music.</li>' +
  '</ol>' +
  '<p><b>The tier doesn’t change the land.</b> It sets how many Relays there are and how close you must be to drain them, ' +
  'how much moss grows, how fast the beam turns and how hard it drains, and how many Moths hatch. ' +
  'One code at two tiers is the same island with a different game on it.</p>' +
  `<p><b>Fairness.</b> On many codes the Keeper sees nearly everything. A level is fair when every Relay found a place, ` +
  `you start hidden, and at least ${MIN_HIDDEN} other tiles are out of the Keeper’s sight. Random only rolls fair codes.</p>` +
  '</details>';

/** Highest tier a free code may be played at: the furthest unlocked, at least FREE_TIER; any in dev builds. */
function topTier(): number {
  if (import.meta.env.DEV) return TIERS.length - 1;
  let top = FREE_TIER;
  for (let t = 0; t < TIERS.length; t++) if (unlocked(t * LEVELS_PER_TIER)) top = Math.max(top, t);
  return top;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
const mossPatches = (w: World) => w.stacks.filter((s) => s.some((e) => e.kind === 'moss')).length;

/**
 * The level maker: type a level code or roll a random fair one, pick the tier it is played at,
 * and look the level over before playing it: a map from above, the land in 3D, the fairness
 * check, some numbers and a difficulty estimate from the planning bot.
 * Campaign codes keep their own tier, so their stars stay earned at that tier.
 */
export class LevelMaker {
  private tier = FREE_TIER;
  private spec: LevelSpec | null = null;
  private sight = false;
  /** 3D view, loaded on first use. */
  private viewer: LevelViewer | null = null;
  private worker: Worker | null = null;
  /** Id of the latest difficulty request: older replies are dropped. */
  private request = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  /** Opens the maker, on the given level if any (the one just played), else on the last one viewed. */
  show(level?: LevelSpec): void {
    this.tier = Math.min(this.tier, topTier());
    if (level && campaignIndex(level.code) < 0) {
      this.spec = level;
      const tier = TIERS.findIndex((t) => t.options === level.options);
      if (tier >= 0) this.tier = tier;
    }
    this.el.style.display = 'flex';
    // Built once: the 3D view lives inside it.
    if (!this.el.firstChild) this.renderShell();
    if (this.spec) void this.view(this.spec.code);
    else {
      this.renderTiers(-1);
      this.el.querySelector<HTMLInputElement>('#maker-code')!.focus();
    }
  }

  hide(): void {
    this.viewer?.hide();
    this.el.style.display = 'none';
  }

  private renderShell(): void {
    this.el.innerHTML =
      '<div class="box">' +
      '<h2>Make a level <button id="maker-close">close [Esc]</button></h2>' +
      '<form id="maker-form"><label>level code <input id="maker-code" inputmode="numeric" autocomplete="off" size="8"></label>' +
      ' <button type="submit">view</button> <button type="button" id="maker-random">random</button></form>' +
      '<div class="tiers" id="maker-tiers"></div><p class="note" id="maker-note"></p>' +
      '<div class="maker-body">' +
      '<div class="maker-side">' +
      `<canvas id="maker-map" style="width:${MAP_PX}px;height:${MAP_PX}px"></canvas>` +
      '<p class="legend"><i class="k"></i> Keeper <i class="r"></i> Relay <i class="w"></i> start <i class="m"></i> moss</p>' +
      `<p class="legend"><label><input type="checkbox" id="maker-sight" ${this.sight ? 'checked' : ''}> Keeper’s sight</label></p>` +
      '<dl id="maker-stats"></dl>' +
      '<p><button id="maker-play" class="primary" disabled>▶ play</button></p>' +
      '</div>' +
      '<div class="maker-stage"><div id="maker-3d"></div><p class="hint">enter a level code, or roll a random one</p></div>' +
      '</div>' +
      HOW_IT_GROWS +
      '</div>';
    const map = this.el.querySelector<HTMLCanvasElement>('#maker-map')!;
    map.width = map.height = MAP_PX * Math.min(2, window.devicePixelRatio || 1);
    this.el.querySelector('#maker-close')!.addEventListener('click', () => this.hide());
    this.el.querySelector('#maker-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = Number(this.el.querySelector<HTMLInputElement>('#maker-code')!.value.trim());
      if (Number.isInteger(code) && code > 0) void this.view(code);
      else this.note('a level code is a whole number above 0', true);
    });
    this.el.querySelector('#maker-random')!.addEventListener('click', () =>
      void this.view(randomFairCode(TIERS[this.tier].options, Math.random)),
    );
    this.el.querySelector('#maker-sight')!.addEventListener('change', (e) => {
      this.sight = (e.target as HTMLInputElement).checked;
      if (this.spec) this.drawMap(this.worldFor(this.spec), this.spec.code);
      this.viewer?.setLayer('sight', this.sight);
    });
    this.el.querySelector('#maker-play')!.addEventListener('click', () => {
      if (!this.spec) return;
      this.hide();
      this.play(this.spec);
    });
  }

  /** Tier tabs: those up to topTier(); a campaign code (ci ≥ 0) shows only its own tier. */
  private renderTiers(ci: number): void {
    const own = ci >= 0 ? tierOf(ci) : -1;
    const top = topTier();
    const box = this.el.querySelector<HTMLElement>('#maker-tiers')!;
    box.innerHTML = TIERS.map((_, t) => {
      const on = own >= 0 ? t === own : t === this.tier;
      const off = own >= 0 ? t !== own : t > top;
      const why = off ? (own >= 0 ? ' · a campaign level keeps its tier' : ' · unlock it in the campaign') : '';
      return `<button data-tier="${t}" class="${on ? 'on' : ''}" ${off ? 'disabled' : ''} title="${tierSummary(t)}${why}">${tierLabel(t)}</button>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('button[data-tier]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tier = Number(b.dataset.tier);
        if (this.spec) void this.view(this.spec.code);
        else this.renderTiers(-1);
      }),
    );
  }

  private note(text: string, error = false): void {
    const el = this.el.querySelector<HTMLElement>('#maker-note')!;
    el.textContent = text;
    el.classList.toggle('bad', error);
  }

  private worldFor(spec: LevelSpec): World {
    return createWorld(generateTerrain({ ...DEFAULT_TERRAIN, seed: spec.code }), spec.code, spec.options);
  }

  private drawMap(world: World, code: number): void {
    const canvas = this.el.querySelector<HTMLCanvasElement>('#maker-map')!;
    drawLevelMap(canvas, world, paletteFor(code), { sight: this.sight ? keeperSightTiles(world) : undefined });
  }

  /** Shows a level: map, numbers, 3D, then the difficulty once the bot has planned it. */
  private async view(code: number): Promise<void> {
    const ci = campaignIndex(code);
    const tier = ci >= 0 ? tierOf(ci) : this.tier;
    const spec = ci >= 0 ? CAMPAIGN[ci] : specAt(code, tier);
    this.spec = spec;
    this.el.querySelector<HTMLInputElement>('#maker-code')!.value = String(code);
    this.renderTiers(ci);
    this.note(ci >= 0 ? `campaign level ${ci + 1} · ${tierSummary(tier)}` : tierSummary(tier));
    const world = this.worldFor(spec);
    this.drawMap(world, code);
    this.renderStats(spec, world, ci);
    this.el.querySelector<HTMLButtonElement>('#maker-play')!.disabled = false;
    this.estimate(spec, tier);
    this.el.querySelector<HTMLElement>('.maker-stage .hint')!.style.display = 'none';
    if (!this.viewer) {
      const { LevelViewer } = await import('./render/levelViewer');
      this.viewer = new LevelViewer(this.el.querySelector('#maker-3d')!, (s) => this.play(s), { embedded: true });
    }
    // The level may have changed, or the maker closed, while the viewer loaded.
    if (this.spec !== spec || !this.open) return;
    this.viewer.show(spec, '');
    this.viewer.setLayer('sight', this.sight);
  }

  private renderStats(spec: LevelSpec, world: World, ci: number): void {
    const fair = isFairWorld(world, spec.relays);
    const hidden = hiddenTiles(world);
    const seen = playerInLampSight(world);
    const relays = `${world.relays.length} / ${spec.relays}` + (spec.options.relayLamps ? `, ${spec.options.relayLamps} with a beam` : '');
    const best = bestStars(spec.code);
    const palette = paletteFor(spec.code);
    const row = (term: string, value: string, cls = '') => `<dt>${term}</dt><dd class="${cls}">${value}</dd>`;
    this.el.querySelector('#maker-stats')!.innerHTML =
      row('level', `code ${spec.code}`) +
      (ci >= 0
        ? row('campaign', `this code is campaign level ${ci + 1} (tier ${tierLabel(tierOf(ci))}), so it plays at that tier` +
            (unlocked(ci) ? '' : ' · not unlocked in the campaign yet'), 'campaign')
        : '') +
      row('fairness', fair ? 'fair' : 'unfair: the Keeper sees too much', fair ? 'ok' : 'bad') +
      row('Relays placed', relays, world.relays.length >= spec.relays ? '' : 'bad') +
      row('your start', seen ? 'in the Keeper’s sight' : 'hidden', seen ? 'bad' : '') +
      row('hiding places', `${hidden} tiles (${MIN_HIDDEN}+ needed)`, hidden >= MIN_HIDDEN ? '' : 'bad') +
      row('highest ground', String(Math.max(...world.terrain.heights))) +
      row('look', `${palette.name} · ${palette.weather}`) +
      row('moss', `${mossPatches(world)} patches`) +
      row('par', clock(spec.par)) +
      (best ? row('your best', `<span class="stars">${stars(best)}</span>`) : '') +
      row('difficulty', '<span id="maker-difficulty">estimating…</span>');
  }

  /** Asks the worker for the bot's plan. A plan still running for another level is abandoned. */
  private estimate(spec: LevelSpec, tier: number): void {
    if (this.busy) {
      this.worker?.terminate();
      this.worker = null;
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('./difficultyWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<DifficultyReply>) => {
        if (e.data.id !== this.request) return;
        this.busy = false;
        const out = this.el.querySelector<HTMLElement>('#maker-difficulty');
        if (!out) return;
        const d = rateDifficulty(this.pendingTier, e.data);
        out.textContent = d.score === null ? 'the bot found no way to the summit' : `${d.label} · the bot needs ${e.data.climbs} climbs`;
        out.title = 'estimated from the tier and how many climbs the planning bot needs';
      };
      this.worker.onerror = () => {
        this.busy = false;
        const out = this.el.querySelector<HTMLElement>('#maker-difficulty');
        if (out) out.textContent = 'unavailable';
      };
    }
    this.pendingTier = tier;
    this.busy = true;
    const request: DifficultyRequest = { id: ++this.request, code: spec.code, options: spec.options };
    this.worker.postMessage(request);
  }

  /** Tier of the level being planned. */
  private pendingTier = FREE_TIER;
  /** A plan is running in the worker. */
  private busy = false;
}
