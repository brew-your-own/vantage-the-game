import { rateDifficulty } from '../core/difficulty';
import { MIN_HIDDEN, hiddenTiles, isFairWorld, randomFairCode } from '../core/fair';
import { keeperSightTiles, playerInLampSight } from '../core/keeper';
import {
  type DialKey,
  type Dials,
  type LevelCode,
  dialInfo,
  hillDial,
  parseLevelCode,
  reliefDial,
  rolledPalette,
  terrainFor,
} from '../core/levelCode';
import {
  FREE_TIER,
  LEVELS_PER_TIER,
  type LevelSpec,
  TIERS,
  buildWorld,
  campaignIndex,
  campaignIndexOf,
  energyShareOf,
  energyStarFor,
  levelCodeOf,
  specFromCode,
  tierOf,
  tierOfSpec,
} from '../core/levels';
import { DEFAULT_TERRAIN } from '../core/terrain';
import { type World, totalEnergy } from '../core/world';
import type { DifficultyReply, DifficultyRequest } from './difficultyWorker';
import { tierLabel, tierSummary } from './tiers';
import { type HtmlValue, html, setHtml, trusted } from './html';
import { bestStars, unlocked } from '../storage/progress';
import { drawLevelMap } from '../render/levelMap';
import type { LevelViewer } from '../render/levelViewer';
import { PALETTES, paletteFor } from '../render/palettes';

/** Size of the map from above, in CSS pixels. */
const MAP_PX = 260;
/** Wait after the last dial move before asking the bot again. */
const ESTIMATE_DELAY_MS = 250;

/** Dials shown as sliders (the tier has its tabs, the palette a list). */
const SLIDERS: readonly DialKey[] = ['h', 'r', 't', 'c', 'e', 'k'];
/** Dials that come from the seed unless set: they get a "rolled" switch. */
const ROLLED: readonly DialKey[] = ['h', 'r', 'p'];

/** How a level code becomes a level (src/core/terrain.ts, level.ts, world.ts, levelCode.ts), for players. */
// The code's own text, with numbers from its constants: no text from outside.
const HOW_IT_GROWS = trusted(
  '<details class="maker-how"><summary>how a level grows from its code</summary>' +
    '<p>A level code is a number, the <b>seed</b>, maybe followed by a dash and <b>dials</b>: a letter and one digit ' +
    'each, like <code>372120-h2k1</code>. The seed drives a random number generator, so the same code always builds the ' +
    'same level: a code is all you need to share one. The dials shape what the seed grows; a dial left out takes its ' +
    'usual value, or, for hill size, relief and palette, the one the seed rolls. Moving a dial reshapes the same island ' +
    'rather than rolling a new one, though the Keeper, your start and the Relays may move with the land.</p>' +
    '<ol>' +
    '<li><b>The land.</b> Smooth fractal noise (layers of soft random waves) is sampled at each of the island’s ' +
    `${3 * DEFAULT_TERRAIN.radius * (DEFAULT_TERRAIN.radius + 1) + 1} hex tiles. The seed sets the noise’s pattern, ` +
    'how broad its hills are (<b>h</b>) and how deep its valleys (<b>r</b>). The <b>e</b> dial can raise a rim of hills ' +
    `at the edge or lower the land to low shores. Heights are cut into terraces 0 to ${DEFAULT_TERRAIN.maxHeight}; ` +
    'tiles then join the height most of their neighbours share, which widens flat ledges (<b>t</b>: how many times), ' +
    `and no step between neighbours may be higher than the <b>c</b> dial (usually ${DEFAULT_TERRAIN.maxStep}).</li>` +
    '<li><b>The Keeper</b> stands on a hilltop near the middle of the island, so its beam sweeps land in every direction: ' +
    'the highest summit, unless the <b>k</b> dial sends it to a lesser hilltop, with taller land around it.</li>' +
    '<li><b>Your start</b> is a low tile, out of the Keeper’s sight when the land allows: the climb is part of the challenge.</li>' +
    '<li><b>Relays</b> go on the upper half of the land, at least 4 tiles from the Keeper and from your start, ' +
    'each as far from the others as it can be. Past tier I, some carry a lamp of their own: one in tier II, one more ' +
    'each tier up to four in tier V. They go to the Relays whose beams would take away the least cover, ' +
    'never to one that would see your start.</li>' +
    '<li><b>Moss</b> is scattered at random over the land; the tier sets how thickly.</li>' +
    '<li><b>Look and sound.</b> The seed picks the island’s palette and its weather (unless the <b>p</b> dial names one), ' +
    'and composes its music.</li>' +
    '</ol>' +
    '<p><b>The tier (s) doesn’t change the land.</b> It sets how many Relays there are and how close you must be to drain ' +
    'them, how much moss grows, how fast the beam turns and how hard it drains, and how many Moths hatch. ' +
    'From Crags (IV) on, the Keeper hunts: when you slip out of its beam it searches where it saw you last, ' +
    'its beam stays strong as Relays fall, and Relay beams hold you too. ' +
    'One code at two tiers is the same island with a different game on it. A campaign level is its bare number; ' +
    'the same number with dials is a level of its own, with its own stars.</p>' +
    `<p><b>Fairness.</b> On many codes the Keeper sees nearly everything. A level is fair when every Relay found a place, ` +
    `you start hidden, and at least ${MIN_HIDDEN} other tiles are out of the Keeper’s sight. Random only rolls fair seeds, ` +
    'and keeps your dials.</p>' +
    '</details>',
);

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
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a dial's value means, in a few words. */
function dialWords(key: DialKey, v: number): string {
  const d = dialInfo(key);
  if (v === d.min && d.low) return d.low;
  if (v === d.max && d.high) return d.high;
  return v === d.usual ? 'usual' : '';
}

/**
 * The level maker, both ways: type a level code and see its level, or turn the dials (and pick
 * a tier) and get the code. Each level shows as a map from above and as land in 3D, with the
 * fairness check, some numbers and a difficulty estimate from the planning bot.
 */
export class LevelMaker {
  /** The code on show, as typed or set by the controls (canonical once shown). */
  private code: LevelCode | null = null;
  private spec: LevelSpec | null = null;
  private sight = false;
  /** 3D view, loaded on first use. */
  private viewer: LevelViewer | null = null;
  private worker: Worker | null = null;
  /** Id of the latest difficulty request: older replies are dropped. */
  private request = 0;
  /** Tier of the level being planned. */
  private pendingTier = FREE_TIER;
  /** A plan is running in the worker. */
  private busy = false;
  private estimateTimer = 0;
  /** A redraw is waiting for the next frame (dials move faster than levels build). */
  private redraw = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
  ) {}

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  /** Opens the maker on the given level if any (from the level browser, or a free level just won), else on the last one shown. */
  show(level?: LevelSpec): void {
    if (level) {
      const parsed = parseLevelCode(levelCodeOf(level));
      if (parsed.ok) this.code = parsed.code;
    }
    this.el.style.display = 'flex';
    // Built once: the 3D view lives inside it.
    if (!this.el.firstChild) this.renderShell();
    if (this.code) void this.view();
    else {
      this.renderTiers();
      this.syncDials();
      this.el.querySelector<HTMLInputElement>('#maker-code')!.focus();
    }
  }

  hide(): void {
    this.viewer?.hide();
    this.el.style.display = 'none';
  }

  private renderShell(): void {
    const sliders = SLIDERS.map((key) => {
      const d = dialInfo(key);
      const rolled =
        ROLLED.includes(key) &&
        html`<label class="rolled" title="take the value the seed rolls"><input type="checkbox" data-rolled="${key}"> rolled</label>`;
      return html`<div class="dial" title="${d.low} ← → ${d.high}"><span class="dial-name">${capitalize(d.name)} <b>${key}</b></span><input type="range" data-dial="${key}" min="${d.min}" max="${d.max}" step="1"><span class="dial-value" data-value="${key}"></span>${rolled}</div>`;
    });
    const palettes = PALETTES.map((p, i) => html`<option value="${i + 1}">${i + 1} · ${p.name} (${p.weather})</option>`);
    setHtml(
      this.el,
      html`<div class="box">
        <h2>Make a level <button id="maker-close">close [Esc]</button></h2>
        <form id="maker-form"><label>level code <input id="maker-code" autocomplete="off" spellcheck="false" size="18" placeholder="372120-h2k1"></label>
        <button type="submit">view</button> <button type="button" id="maker-random">random</button></form>
        <div class="tiers" id="maker-tiers"></div><p class="note" id="maker-note"></p>
        <div class="maker-dials">
          ${sliders}
          <div class="dial"><span class="dial-name">Palette <b>p</b></span><select id="maker-palette"><option value="">rolled</option>${palettes}</select></div>
          <div class="dial"><button type="button" id="maker-reset">usual dials</button></div>
        </div>
        <div class="maker-body">
          <div class="maker-side">
            <canvas id="maker-map" style="width:${MAP_PX}px;height:${MAP_PX}px"></canvas>
            <p class="legend"><i class="k"></i> Keeper <i class="r"></i> Relay <i class="w"></i> start <i class="m"></i> moss</p>
            <p class="legend"><label><input type="checkbox" id="maker-sight" ${this.sight && html`checked`}> Keeper’s sight</label></p>
            <dl id="maker-stats"></dl>
            <p><button id="maker-play" class="primary" disabled>▶ play</button></p>
          </div>
          <div class="maker-stage"><div id="maker-3d"></div><p class="hint">enter a level code, or roll a random one</p></div>
        </div>
        ${HOW_IT_GROWS}
      </div>`,
    );
    const map = this.el.querySelector<HTMLCanvasElement>('#maker-map')!;
    map.width = map.height = MAP_PX * Math.min(2, window.devicePixelRatio || 1);
    this.el.querySelector('#maker-close')!.addEventListener('click', () => this.hide());
    this.el.querySelector('#maker-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const parsed = parseLevelCode(this.el.querySelector<HTMLInputElement>('#maker-code')!.value);
      if (!parsed.ok) return this.note(parsed.error, true);
      this.code = parsed.code;
      void this.view();
    });
    this.el.querySelector('#maker-random')!.addEventListener('click', () => this.random());
    this.el
      .querySelectorAll<HTMLInputElement>('input[data-dial]')
      .forEach((input) => input.addEventListener('input', () => this.setDial(input.dataset.dial as DialKey, Number(input.value))));
    this.el.querySelectorAll<HTMLInputElement>('input[data-rolled]').forEach((box) =>
      box.addEventListener('change', () => {
        const key = box.dataset.rolled as DialKey;
        // Unticked, the dial starts from the value the seed rolled, so nothing jumps.
        this.setDial(key, box.checked ? undefined : this.rolledValue(key));
      }),
    );
    this.el.querySelector<HTMLSelectElement>('#maker-palette')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.setDial('p', v === '' ? undefined : Number(v));
    });
    this.el.querySelector('#maker-reset')!.addEventListener('click', () => {
      if (!this.code) return;
      const { s } = this.code.dials;
      this.code = { seed: this.code.seed, dials: s === undefined ? {} : { s } };
      this.schedule();
    });
    this.el.querySelector('#maker-sight')!.addEventListener('change', (e) => {
      this.sight = (e.target as HTMLInputElement).checked;
      if (this.spec) this.drawMap(buildWorld(this.spec), this.spec);
      this.viewer?.setSight(this.sight);
    });
    this.el.querySelector('#maker-play')!.addEventListener('click', () => {
      if (!this.spec) return;
      this.hide();
      this.play(this.spec);
    });
  }

  /** The tier (index) of the code on show. */
  private tier(): number {
    return this.spec ? tierOfSpec(this.spec) : FREE_TIER;
  }

  /** Why the level can't be played yet (a locked campaign level, or a tier past topTier()), else null. Dev builds play anything. */
  private lockedReason(spec: LevelSpec, tier: number): string | null {
    if (import.meta.env.DEV) return null;
    const ci = campaignIndexOf(spec);
    if (ci >= 0) return unlocked(ci) ? null : `win campaign level ${ci} to unlock this level`;
    return tier > topTier() ? `unlock tier ${tierLabel(tier)} in the campaign to play it` : null;
  }

  /** The value the seed rolls for h, r or p (what the dial shows when left to the seed). */
  private rolledValue(key: DialKey): number {
    const seed = this.code?.seed ?? 1;
    if (key === 'p') return rolledPalette(seed) + 1;
    const shape = terrainFor(seed).shape!;
    return key === 'h' ? hillDial(shape.rolledHillFreq) : reliefDial(shape.rolledRelief);
  }

  /** Sets one dial (undefined: back to the usual or rolled value), then shows the new level. */
  private setDial(key: DialKey, value: number | undefined): void {
    if (!this.code) this.code = { seed: 1, dials: {} };
    const dials: Dials = { ...this.code.dials };
    if (value === undefined) delete dials[key];
    else dials[key] = value;
    this.code = { seed: this.code.seed, dials };
    this.schedule();
  }

  /** Shows the code at the next frame: dragging a slider sends many values, one level a frame is enough. */
  private schedule(): void {
    if (this.redraw) return;
    this.redraw = requestAnimationFrame(() => {
      this.redraw = 0;
      void this.view();
    });
  }

  /** A random fair seed for the current dials and tier. */
  private random(): void {
    const dials: Dials = { ...this.code?.dials, s: this.tier() + 1 };
    const seed = randomFairCode(TIERS[this.tier()].options, Math.random, 60, dials);
    this.code = { seed, dials };
    void this.view();
  }

  /** Tier tabs: those up to topTier(), and the code's own even when locked. */
  private renderTiers(): void {
    const current = this.tier();
    const top = topTier();
    const box = this.el.querySelector<HTMLElement>('#maker-tiers')!;
    const tabs = TIERS.map((_, t) => {
      const off = t > top && t !== current;
      const why = off ? ' · unlock it in the campaign' : '';
      return html`<button data-tier="${t}" class="${t === current ? 'on' : ''}" ${off && html`disabled`} title="tier dial s${t + 1} · ${tierSummary(t)}${why}">${tierLabel(t)}</button>`;
    });
    setHtml(box, html`${tabs}`);
    box
      .querySelectorAll<HTMLButtonElement>('button[data-tier]')
      .forEach((b) => b.addEventListener('click', () => this.setDial('s', Number(b.dataset.tier) + 1)));
  }

  /** Puts the controls in step with the code on show. */
  private syncDials(): void {
    const dials = this.spec?.dials ?? {};
    for (const key of SLIDERS) {
      const set = dials[key];
      const rolled = ROLLED.includes(key) && set === undefined;
      const value = set ?? (rolled ? this.rolledValue(key) : dialInfo(key).usual!);
      const slider = this.el.querySelector<HTMLInputElement>(`input[data-dial="${key}"]`)!;
      slider.value = String(value);
      slider.disabled = rolled;
      const box = this.el.querySelector<HTMLInputElement>(`input[data-rolled="${key}"]`);
      if (box) box.checked = rolled;
      const words = dialWords(key, value);
      this.el.querySelector<HTMLElement>(`[data-value="${key}"]`)!.textContent = `${key}${value}${words && !rolled ? ` · ${words}` : ''}`;
    }
    this.el.querySelector<HTMLSelectElement>('#maker-palette')!.value = dials.p === undefined ? '' : String(dials.p);
  }

  private note(text: string, error = false): void {
    const el = this.el.querySelector<HTMLElement>('#maker-note')!;
    el.textContent = text;
    el.classList.toggle('bad', error);
  }

  private drawMap(world: World, spec: LevelSpec): void {
    const canvas = this.el.querySelector<HTMLCanvasElement>('#maker-map')!;
    drawLevelMap(canvas, world, paletteFor(spec.code, spec.dials?.p), { sight: this.sight ? keeperSightTiles(world) : undefined });
  }

  /** Shows the code: its canonical spelling, the controls, map, numbers, 3D, then the difficulty. */
  private async view(): Promise<void> {
    if (!this.code) return;
    const spec = specFromCode(this.code);
    this.spec = spec;
    const text = levelCodeOf(spec);
    const parsed = parseLevelCode(text);
    if (parsed.ok) this.code = parsed.code;
    this.el.querySelector<HTMLInputElement>('#maker-code')!.value = text;
    const tier = this.tier();
    this.renderTiers();
    this.syncDials();
    this.note(tierSummary(tier));
    const world = buildWorld(spec);
    this.drawMap(world, spec);
    this.renderStats(spec, world);
    const locked = this.lockedReason(spec, tier);
    const play = this.el.querySelector<HTMLButtonElement>('#maker-play')!;
    play.disabled = locked !== null;
    play.title = locked ?? '';
    window.clearTimeout(this.estimateTimer);
    this.estimateTimer = window.setTimeout(() => this.estimate(spec, tier), ESTIMATE_DELAY_MS);
    this.el.querySelector<HTMLElement>('.maker-stage .hint')!.style.display = 'none';
    if (!this.viewer) {
      const { LevelViewer } = await import('../render/levelViewer');
      this.viewer = new LevelViewer(this.el.querySelector('#maker-3d')!);
    }
    // The level may have changed, or the maker closed, while the viewer loaded.
    if (this.spec !== spec || !this.open) return;
    this.viewer.show(spec);
    this.viewer.setSight(this.sight);
  }

  private renderStats(spec: LevelSpec, world: World): void {
    const ci = campaignIndexOf(spec);
    const fromCampaign = ci < 0 ? campaignIndex(spec.code) : -1;
    const fair = isFairWorld(world, spec.options.relays);
    const hidden = hiddenTiles(world);
    const seen = playerInLampSight(world);
    const relays =
      `${world.relays.length} / ${spec.options.relays}` + (spec.options.relayLamps ? `, ${spec.options.relayLamps} with a beam` : '');
    const best = bestStars(levelCodeOf(spec));
    const palette = paletteFor(spec.code, spec.dials?.p);
    const heights = world.terrain.heights;
    const row = (term: string, value: HtmlValue, cls = '') => html`<dt>${term}</dt><dd class="${cls}">${value}</dd>`;
    setHtml(
      this.el.querySelector('#maker-stats')!,
      html`${[
        row('level', `code ${levelCodeOf(spec)}`),
        (
          ci >= 0
            ? row(
                'campaign',
                `this code is campaign level ${ci + 1} (tier ${tierLabel(tierOf(ci))})` +
                  (unlocked(ci) ? '' : ' · not unlocked in the campaign yet'),
                'campaign',
              )
            : ''
        ),
        (
          fromCampaign >= 0
            ? row('campaign', `campaign level ${fromCampaign + 1}’s seed with dials: a level of its own, with its own stars`)
            : ''
        ),
        row('fairness', fair ? 'fair' : 'unfair: the Keeper sees too much', fair ? 'ok' : 'bad'),
        row('Relays placed', relays, world.relays.length >= spec.options.relays ? '' : 'bad'),
        row('your start', seen ? 'in the Keeper’s sight' : 'hidden', seen ? 'bad' : ''),
        row('hiding places', `${hidden} tiles (${MIN_HIDDEN}+ needed)`, hidden >= MIN_HIDDEN ? '' : 'bad'),
        row('heights', `Keeper on ${heights[world.keeper.cell]} · highest ground ${Math.max(...heights)}`),
        row('look', `${palette.name} · ${palette.weather}`),
        row('moss', `${mossPatches(world)} patches`),
        row('par', clock(spec.par)),
        row(
          'energy star',
          `${energyStarFor(world, spec)}+ energy at the summit: ${Math.round(energyShareOf(spec) * 100)}% of the island’s ${totalEnergy(world)}`,
        ),
        best ? row('your best', html`<span class="stars">${stars(best)}</span>`) : null,
        row('difficulty', html`<span id="maker-difficulty">estimating…</span>`),
      ]}`,
    );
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
    const request: DifficultyRequest = { id: ++this.request, code: spec.code, options: spec.options, dials: spec.dials };
    this.worker.postMessage(request);
  }
}
