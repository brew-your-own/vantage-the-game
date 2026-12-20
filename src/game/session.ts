import {
  CAMPAIGN,
  FREE_TIER,
  LEVELS_PER_TIER,
  type LevelSpec,
  TUTORIAL,
  buildWorld,
  campaignIndexOf,
  energyStarFor,
  levelCodeOf,
  specFor,
  starsFor,
  tierOf,
} from '../core/levels';
import { isFairWorld } from '../core/fair';
import type { World } from '../core/world';
import { tierLabel, tierSummary } from '../ui/tiers';
import { STEPS, type TutorialSignal, advance, enterStep } from './tutorial';

/**
 * The level being played, from loading it to leaving it. A new level is a new session:
 * nothing of the last one carries over. The title screen and the flyover have none.
 */
export interface Session {
  /** The number part of the level code: its generator seed (never the Seed object). */
  readonly code: number;
  readonly spec: LevelSpec;
  /** The tutorial: a guided level with its own options and step panel. */
  readonly tutorial: boolean;
  readonly world: World;
  /** Energy to hold at the summit for the energy star (none in the tutorial). */
  readonly energyGoal: number | null;
  /** Index in the campaign, or -1 (the tutorial, a free level). */
  readonly campaignIndex: number;
  /** The tutorial's step, and how far the view has turned on its first step (radians). */
  tutorialStep: number;
  lookTravel: number;
  lastYaw: number;
}

/** `played` overrides the code's own spec (the dev level explorer plays any code at any tier). */
export function startSession(code: number, asTutorial = false, played?: LevelSpec): Session {
  const spec = asTutorial ? TUTORIAL : (played ?? specFor(code));
  const world = buildWorld(spec);
  return {
    code,
    spec,
    tutorial: asTutorial,
    world,
    energyGoal: asTutorial ? null : energyStarFor(world, spec),
    campaignIndex: asTutorial ? -1 : campaignIndexOf(spec),
    tutorialStep: 0,
    lookTravel: 0,
    lastYaw: 0,
  };
}

/** How far the view must turn on the tutorial's first step (radians). */
const LOOK_AROUND = 1.5;

/**
 * Moves the tutorial on after `signal` (or after a change in the world), setting the world up
 * for the new step. True if the step changed.
 */
export function stepTutorial(s: Session, signal?: TutorialSignal): boolean {
  if (!s.tutorial) return false;
  const next = advance(s.tutorialStep, s.world, signal);
  if (next === s.tutorialStep) return false;
  s.tutorialStep = next;
  enterStep(s.world, next);
  return true;
}

/** The tutorial's first step is looking around: counts how far the view turns. True once it has. */
export function trackLook(s: Session, yaw: number): boolean {
  if (!s.tutorial || s.tutorialStep !== 0) return false;
  s.lookTravel += Math.abs(yaw - s.lastYaw);
  s.lastYaw = yaw;
  return s.lookTravel > LOOK_AROUND;
}

/**
 * On the Moth step a Moth hatches in view as the step starts (`entering`; others may be out
 * of sight), and again whenever none is left to swat.
 */
export function wantsTutorialMoth(s: Session, entering: boolean): boolean {
  if (!s.tutorial || !STEPS[s.tutorialStep]?.needsMoth) return false;
  return entering || s.world.moths.length === 0;
}

/** The tutorial step to show, or null when there is none (not the tutorial, or finished). */
export function tutorialPanelStep(s: Session | null): number | null {
  if (!s?.tutorial || s.world.status !== 'playing' || s.tutorialStep >= STEPS.length) return null;
  return s.tutorialStep;
}

/** What the HUD calls the level. */
export function sessionLabel(s: Session): string {
  if (s.tutorial) return 'tutorial';
  if (s.campaignIndex >= 0) return `level ${s.campaignIndex + 1}/${CAMPAIGN.length} · code ${s.code}`;
  return `level code ${levelCodeOf(s.spec)}`;
}

/**
 * The tier (index) a random level is played at from here: the tier of the level on screen (a
 * campaign level's, or a free level's own tier dial); FREE_TIER in the tutorial or with no level.
 */
export function randomTier(s: Session | null): number {
  return !s || s.tutorial ? FREE_TIER : (s.spec.tier ?? FREE_TIER);
}

/**
 * The level after this one: level 1 after the tutorial, the next campaign level, else a random
 * one at the tier of this one (after level 50, a Peaks level), from `randomLevel(tier)`.
 */
export function nextLevel(s: Session, randomLevel: (tier: number) => LevelSpec): LevelSpec {
  if (s.tutorial) return CAMPAIGN[0];
  const i = s.campaignIndex;
  return i >= 0 && i + 1 < CAMPAIGN.length ? CAMPAIGN[i + 1] : randomLevel(randomTier(s));
}

/** Where a won level is saved (storage/progress.ts in the game). */
export interface WinStore {
  /** Keeps the stars if they beat the best for this level code; true when they did. */
  stars(code: string, stars: number): boolean;
  tutorialDone(): void;
}

/**
 * Saves a won level the moment it is won: its stars under its level code, or the tutorial
 * as done. The win screen shows a moment later, and the player may have moved on by then.
 * True when the stars beat the best so far.
 */
export function recordWin(s: Session, store: WinStore): boolean {
  if (s.world.status !== 'won') return false;
  if (s.tutorial) {
    store.tutorialDone();
    return false;
  }
  return store.stars(levelCodeOf(s.spec), starsFor(s.world, s.spec));
}

export interface Notice {
  text: string;
  error?: boolean;
  seconds: number;
}

/** What the game says as the level starts: a harsh free level, or a new tier. */
export function startNotices(s: Session): Notice[] {
  const out: Notice[] = [];
  // Typed or linked codes may be harsh; random ones never are.
  if (!s.tutorial && s.campaignIndex < 0 && !isFairWorld(s.world, s.spec.options.relays)) {
    out.push({ text: 'a harsh level: the Keeper sees most of this land', error: true, seconds: 4 });
  }
  // The first level of each tier announces the step up.
  const i = s.campaignIndex;
  if (i > 0 && i % LEVELS_PER_TIER === 0) {
    out.push({ text: `tier ${tierLabel(tierOf(i))}: ${tierSummary(tierOf(i))}`, seconds: 5 });
  }
  return out;
}

/** The page's address while playing: ?level=<full code> or ?tutorial (the old ?seed and ?tier dropped). */
export function sessionUrl(s: Session, href: string): string {
  const url = new URL(href);
  for (const k of ['seed', 'tier', 'level', 'tutorial']) url.searchParams.delete(k);
  if (s.tutorial) url.searchParams.set('tutorial', '');
  // The full level code: its dials (tier included) travel with it.
  else url.searchParams.set('level', levelCodeOf(s.spec));
  return url.toString();
}

/** The page's address on the title screen: no level. */
export function titleUrl(href: string): string {
  const url = new URL(href);
  for (const k of ['level', 'seed', 'tutorial', 'tier']) url.searchParams.delete(k);
  return url.toString();
}
