import { TIERS } from '../core/levels';
import type { LossCause } from '../core/sim';
import { clockText } from './hud';
import { type Html, html } from './html';

const star = (on: boolean) => html`<span class="${on ? 'on' : 'off'}">★</span>`;

/** The screen after losing a level. The tutorial isn't recorded, so it has no playback. */
export function lostHtml(cause: LossCause, tutorial = false): Html {
  const why = cause === 'beam' ? 'The Keeper drained your last energy.' : 'A moth fed on your last energy.';
  return html`<h1>YOUR LIGHT WENT OUT</h1><p>${why}</p><p>[Enter] retry this level${!tutorial && ' · [P] watch playback'} · [M] title screen</p>`;
}

export interface WinSummary {
  energy: number;
  /** Energy to hold for the energy star, and that as a share of the island's. */
  goal: number;
  share: number;
  time: number;
  par: number;
  newBest: boolean;
  /** Campaign index of the level won, or -1 for a free level (typed, linked or made). */
  campaign: number;
  campaignLength: number;
  /** Tier (index) of the level won: the random level after the campaign, or after a free level, is played at it. */
  tier: number;
}

/** The screen after winning a level: its three stars, and what next. */
export function wonHtml(w: WinSummary): Html {
  const energyStar = w.energy >= w.goal;
  const timeStar = w.time <= w.par;
  const free = w.campaign < 0;
  const next = !free && w.campaign + 1 < w.campaignLength ? `level ${w.campaign + 2}` : `a new ${TIERS[w.tier].name} level`;
  // A free level may have come from the level maker: a way back to it.
  const keys = `[Enter] ${next} · [R] replay · [P] watch playback${free ? ' · [L] level maker' : ''} · [M] title screen`;
  return html`<h1 class="won">THE SUMMIT IS YOURS</h1>
    <p class="stars">${star(true)}${star(energyStar)}${star(timeStar)}</p>
    <p>${star(true)} took the summit · ${star(energyStar)} held ${w.energy} energy,
    needed ${w.goal} (${Math.round(w.share * 100)}% of the island’s)
    · ${star(timeStar)} within par (${clockText(w.time)} / ${clockText(w.par)})</p>
    ${w.newBest && html`<p>new best!</p>`}
    <p>${keys}</p>`;
}

/** The screen after the tutorial's summit. */
export function tutorialDoneHtml(): Html {
  return html`<h1 class="won">TUTORIAL COMPLETE</h1>
    <p>That is the whole game. Real levels have more Relays, to drain from ever closer, a faster beam and hungrier moths:<br>
    hide from the beam, climb high, and spend your energy wisely.</p>
    <p>[Enter] level 1 · [R] replay the tutorial · [M] title screen</p>`;
}
