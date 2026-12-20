import { CAMPAIGN, FREE_TIER, LEVELS_PER_TIER, TIERS } from '../core/levels';

/** Best stars per level code, kept in this browser only. Storage may be unavailable. */
const KEY = 'vantage.progress.v1';

type Progress = Record<string, number>;

function load(): Progress {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Progress) : {};
  } catch {
    return {};
  }
}

let progress = load();

/** Best stars for a level, by its canonical level code (a bare campaign code is just its number). */
export function bestStars(code: number | string): number {
  return progress[String(code)] ?? 0;
}

/** Best stars by level code, every level won in this browser. */
export function allBest(): Readonly<Record<string, number>> {
  return progress;
}

/** Records a result; returns true when it beat the previous best. */
export function recordStars(code: number | string, stars: number): boolean {
  if (stars <= bestStars(code)) return false;
  progress = { ...progress, [String(code)]: stars };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Private mode or blocked storage: progress lasts for this visit only.
  }
  return true;
}

/**
 * Merges best stars from elsewhere (a downloaded play log): each level keeps the higher of the
 * two. Returns how many levels gained stars.
 */
export function mergeBest(incoming: Readonly<Record<string, number>>): number {
  let raised = 0;
  const next = { ...progress };
  for (const [code, n] of Object.entries(incoming)) {
    const stars = Math.min(3, Math.floor(n));
    if (!(stars > (next[code] ?? 0))) continue;
    next[code] = stars;
    raised++;
  }
  if (!raised) return 0;
  progress = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Private mode or blocked storage: progress lasts for this visit only.
  }
  return raised;
}

/**
 * Campaign level i is open when it is the first, the one before it has been won, or it has
 * been won itself (so a reordered campaign never locks a level you already beat).
 */
export function unlocked(index: number): boolean {
  if (index >= CAMPAIGN.length) return false;
  return index === 0 || bestStars(CAMPAIGN[index - 1].code) > 0 || bestStars(CAMPAIGN[index].code) > 0;
}

/** Highest tier a free code may be played at: the furthest unlocked, at least FREE_TIER; any in dev builds. */
export function topTier(): number {
  if (import.meta.env.DEV) return TIERS.length - 1;
  let top = FREE_TIER;
  for (let t = 0; t < TIERS.length; t++) if (unlocked(t * LEVELS_PER_TIER)) top = Math.max(top, t);
  return top;
}

export function totalStars(): number {
  return CAMPAIGN.reduce((sum, s) => sum + bestStars(s.code), 0);
}

const TUTORIAL_KEY = 'vantage.tutorial.v1';

/** Has the tutorial been finished in this browser? */
export function tutorialDone(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markTutorialDone(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, 'done');
  } catch {
    // Remembered for this visit only.
  }
}
