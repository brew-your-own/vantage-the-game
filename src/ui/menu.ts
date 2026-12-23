import { CAMPAIGN, LEVELS_PER_TIER, TIERS, tierOf } from '../core/levels';
import { ACTIONS, ACTION_LABELS, DEFAULT_KEYS, type GameAction, keyLabel, rebind } from '../input/keymap';
import { tierLabel, tierSummary } from './tiers';
import { bestStars, totalStars, tutorialDone, unlocked } from '../storage/progress';
import { RESOLUTIONS, resolutionLabel } from '../render/resolution';
import { TEXT_SIZES, type Settings, saveSettings } from '../storage/settings';
import { REPO_URL, VERSION } from '../version';
import { VOICE_CREDIT, anyRecording } from '../audio/voice';
import { type Html, html, setHtml, trusted } from './html';
import { find } from './dom';

const GITHUB_MARK = trusted(
  '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>',
);

const RESOLUTION_TITLE =
  'how many of the screen’s pixels to draw: fewer is faster but softer. Auto draws fewer while frames run slow, and more when there is room';

/** GitHub link and the build's version (a tag, or a commit), which opens the release notes; bottom right of the menu. */
function creditsHtml(): Html {
  return html`<div class="credits">
    ${anyRecording && html`<a href="https://elevenlabs.io" target="_blank" rel="noopener">${VOICE_CREDIT}</a>`}
    <a href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_MARK}<span>source on GitHub</span></a>
    <button id="show-notes" class="version" title="release notes">${VERSION}</button>
  </div>`;
}

/** What the menu shows and does: the game's state, read when it renders, and what its buttons start. */
export interface MenuHost {
  settings: Settings;
  /** On the title screen (no game behind the menu to go back to). */
  onTitle(): boolean;
  /** Campaign index of the level being played, or -1. */
  campaignIndex(): number;
  muted(): boolean;
  musicOn(): boolean;
  /** The share of the screen's pixels across the game draws at now (auto changes it). */
  resolution(): number;
  /** Name of the local voice the Keeper speaks with, if one was found. */
  voiceName(): string | null;
  playLevel(code: number): void;
  playTutorial(): void;
  toTitle(): void;
  makeLevel(): void;
  browseLevels(): void;
  showStats(): void;
  showLines(): void;
  showNotes(): void;
  toggleMute(): void;
  toggleMusic(): void;
  toggleVoice(): void;
  toggleFullscreen(): void;
  /** Settings changed: apply the accessibility ones. */
  applySettings(): void;
  /** A key was rebound (a click to confirm). */
  rebound(): void;
}

/**
 * The menu: levels by tier, the tutorial, the level maker, browser and stats, and controls &
 * settings (key remapping, sound, accessibility). It renders from scratch each time it opens
 * or something in it changes.
 */
export class Menu {
  private shown = false;
  /** The tier the level grid shows; null follows defaultTier(). */
  private tier: number | null = null;
  /** The controls & settings section is open. */
  private controlsOpen = false;
  /** The action waiting for a new key, if any. */
  private rebindingAction: GameAction | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly host: MenuHost,
  ) {}

  get open(): boolean {
    return this.shown;
  }

  /** A key is being rebound: the next key press is the new binding (captureKey). */
  get rebinding(): boolean {
    return this.rebindingAction !== null;
  }

  /** Opens it, or renders it again if open. */
  show(): void {
    this.shown = true;
    document.body.classList.add('menu-open');
    this.render();
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.shown = false;
    document.body.classList.remove('menu-open');
    this.rebindingAction = null;
    this.el.style.display = 'none';
  }

  /** Renders it again if open (a setting changed elsewhere). */
  refresh(): void {
    if (this.shown) this.show();
  }

  /** The level grid follows the level being played again (a new level was loaded). */
  resetTier(): void {
    this.tier = null;
  }

  /** While a key is being rebound, takes the next key press; true if it did. */
  captureKey(e: KeyboardEvent): boolean {
    if (!this.rebindingAction) return false;
    e.preventDefault();
    const s = this.host.settings;
    if (e.key !== 'Escape') s.keys = rebind(s.keys, this.rebindingAction, e.key);
    saveSettings(s);
    this.rebindingAction = null;
    this.host.rebound();
    this.show();
    return true;
  }

  /** The tier of the level being played, else of the furthest unlocked level. */
  private defaultTier(): number {
    const i = this.host.campaignIndex();
    if (i >= 0) return tierOf(i);
    let last = 0;
    CAMPAIGN.forEach((_, j) => {
      if (unlocked(j)) last = j;
    });
    return tierOf(last);
  }

  private render(): void {
    const { host } = this;
    const title = host.onTitle();
    const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
    const tier = this.tier ?? this.defaultTier();
    const first = tier * LEVELS_PER_TIER;
    const current = host.campaignIndex();
    // A button's `disabled` is an attribute with no value: present or not.
    const disabled = (off: boolean) => off && html`disabled`;
    const tiles = CAMPAIGN.slice(first, first + LEVELS_PER_TIER).map((s, j) => {
      const i = first + j;
      const open = unlocked(i);
      return html`<button data-code="${s.code}" ${disabled(!open)} class="${i === current ? 'current' : ''}"
        title="level ${i + 1} · level code ${s.code}"><b>${i + 1}</b><span>${open ? stars(bestStars(s.code)) : 'locked'}</span><small>code ${s.code}</small></button>`;
    });
    const tierTabs = TIERS.map(
      (_, t) =>
        html`<button data-tier="${t}" class="${t === tier ? 'on' : ''}" ${disabled(!unlocked(t * LEVELS_PER_TIER))}
          title="${tierSummary(t)}">${tierLabel(t)}</button>`,
    );
    const tutorialButton = tutorialDone()
      ? html`<button id="start-tutorial">replay the tutorial</button>`
      : html`<button id="start-tutorial" class="primary">▶ new here? play the tutorial</button>`;
    const fullscreen =
      document.fullscreenEnabled && html` <button id="toggle-fullscreen">fullscreen: ${document.fullscreenElement ? 'on' : 'off'}</button>`;
    const el = this.el;
    setHtml(
      el,
      html`${!title && html`<h1>VANTAGE</h1>`}
        <p class="lead">Drain the Keeper’s Relays from above and close by. When its lamp goes dark, take its summit.</p>
        <p>${tutorialButton}${fullscreen}</p>
        <div class="tiers">${tierTabs}</div>
        <p class="tier-note">${tierSummary(tier)}</p>
        <div class="levels">${tiles}</div>
        <p>${totalStars()} / ${CAMPAIGN.length * 3} stars · each level: win, hold a share of the island’s energy (more each tier), beat par</p>
        <p><button id="make-level">make a level</button> · <button id="browse-levels">browse levels</button> ·
        <button id="show-stats">high scores &amp; stats</button></p>
        ${this.controlsHtml()}
        ${!title && html`<p class="keys">[M] or [Esc] back to the game · <button id="to-title">title screen</button></p>`}
        ${creditsHtml()}`,
    );
    const details = find<HTMLDetailsElement>(el, 'details');
    details.addEventListener('toggle', () => (this.controlsOpen = details.open));
    el.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach((b) => {
      b.addEventListener('click', () => {
        this.rebindingAction = b.dataset.action as GameAction;
        b.textContent = 'press a key…';
      });
    });
    const on = (id: string, f: () => void) => el.querySelector(id)?.addEventListener('click', f);
    on('#toggle-sound', () => host.toggleMute());
    on('#toggle-music', () => host.toggleMusic());
    on('#toggle-voice', () => host.toggleVoice());
    on('#keeper-lines', () => host.showLines());
    on('#toggle-fullscreen', () => host.toggleFullscreen());
    const setting = (id: string, change: (s: Settings) => void) =>
      on(id, () => {
        change(host.settings);
        saveSettings(host.settings);
        host.applySettings();
        this.show();
      });
    setting('#toggle-cb', (s) => (s.colorBlind = !s.colorBlind));
    setting('#toggle-motion', (s) => (s.reducedMotion = !s.reducedMotion));
    setting('#toggle-effects', (s) => (s.effects = !s.effects));
    setting('#resolution', (s) => (s.resolution = RESOLUTIONS[(RESOLUTIONS.indexOf(s.resolution) + 1) % RESOLUTIONS.length]));
    setting('#text-size', (s) => (s.textSize = TEXT_SIZES[(TEXT_SIZES.indexOf(s.textSize) + 1) % TEXT_SIZES.length]));
    setting('#reset-keys', (s) => (s.keys = { ...DEFAULT_KEYS }));
    el.querySelectorAll<HTMLButtonElement>('.levels button').forEach((b) => {
      b.addEventListener('click', () => host.playLevel(Number(b.dataset.code)));
    });
    on('#make-level', () => host.makeLevel());
    on('#browse-levels', () => host.browseLevels());
    on('#show-stats', () => host.showStats());
    on('#show-notes', () => host.showNotes());
    el.querySelectorAll<HTMLButtonElement>('button[data-tier]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tier = Number(b.dataset.tier);
        this.show();
      }),
    );
    on('#start-tutorial', () => host.playTutorial());
    on('#to-title', () => host.toTitle());
  }

  private controlsHtml(): Html {
    const { settings, voiceName } = this.host;
    const K = (a: GameAction) => keyLabel(settings.keys[a]);
    const voice = voiceName();
    // The music panel exists only in dev builds.
    const rows = ACTIONS.filter((a) => a !== 'musicPanel' || import.meta.env.DEV).map(
      (a) => html`<tr><td>${ACTION_LABELS[a]}</td><td><button data-action="${a}">${K(a)}</button></td></tr>`,
    );
    const voiceTitle = voice ? `local voice: ${voice}` : 'no local voice found: recorded lines only, the others as subtitles';
    return html`<details ${this.controlsOpen && html`open`}><summary>controls &amp; settings</summary>
      <p><button id="toggle-sound">sound: ${this.host.muted() ? 'off' : 'on'}</button>
      <button id="toggle-music">music: ${this.host.musicOn() ? 'on' : 'off'}</button>
      <button id="toggle-voice" title="${voiceTitle}">Keeper voice: ${settings.voice ? 'on' : 'off'}</button>
      <button id="keeper-lines">Keeper’s lines</button>
      <button id="reset-keys">reset keys</button></p>
      <p><button id="toggle-cb">colour-blind mode: ${settings.colorBlind ? 'on' : 'off'}</button>
      <button id="toggle-motion">reduced motion: ${settings.reducedMotion ? 'on' : 'off'}</button>
      <button id="text-size">text size: ${Math.round(settings.textSize * 100)}%</button>
      <button id="toggle-effects">glow &amp; mist: ${settings.effects ? 'on' : 'off'}</button>
      <button id="resolution" title="${RESOLUTION_TITLE}">resolution: ${resolutionLabel(settings.resolution, this.host.resolution())}</button></p>
      <table class="controls">${rows}</table>
      <p class="keys">click a key, then press the new one · M, Esc and Enter are fixed · mouse: look, click harvests</p>
    </details>`;
  }
}
