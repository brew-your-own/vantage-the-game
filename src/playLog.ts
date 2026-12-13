import { CAMPAIGN, ENERGY_STAR, LEVELS_PER_TIER, TIERS } from './core/levels';
import { ECOLOGY, BEAM } from './core/constants';
import { ENERGY } from './core/world';

/**
 * Every attempt at a level, kept in this browser: how it ended, how long it took, where the
 * energy went and what the player did. The stats screen reads it, and it downloads as JSON
 * for tuning the levels and their difficulty. The tutorial is not logged.
 */
const KEY = 'vantage.plays.v1';
/** Oldest attempts are dropped past this many (a few hundred KB at most). */
const MAX_RUNS = 2000;
/** An attempt left this soon, with nothing done, isn't logged (a misclick, a peek at the level). */
const MIN_QUIT_SECONDS = 5;

export type Outcome = 'won' | 'lost' | 'quit';

/** Counts of the player's actions in one attempt. */
export interface ActionCounts {
  harvest: number;
  /** Moth swarms swatted (harvests of a Moth). */
  swat: number;
  shard: number;
  husk: number;
  seed: number;
  feed: number;
  transfer: number;
  scatter: number;
  /** Actions refused (out of reach, not enough energy…). */
  failed: number;
}

export interface Run {
  /** Canonical level code (a bare campaign code is its number). */
  code: string;
  /** Campaign level number (1-based) when the code is a campaign level, else null. */
  campaign: number | null;
  /** Tier, 1-based (the s dial). */
  tier: number;
  /** The game build that played it (a tag like v1.6.1, or a commit). */
  build: string;
  /** When the attempt started (ISO time). */
  started: string;
  outcome: Outcome;
  /** What took the last energy, when lost. */
  cause?: 'beam' | 'moth';
  /** Seconds of game time (pauses and menus don't count). */
  time: number;
  par: number;
  stars: number;
  /** Energy at the start, at the end, and the most held at once. */
  energyStart: number;
  energyEnd: number;
  energyPeak: number;
  /** Energy taken by beams, and by Moths. */
  burned: number;
  leeched: number;
  relays: number;
  relaysDrained: number;
  /** Game time each Relay was drained at, in order. */
  relayTimes: number[];
  /** Seconds spent inside a beam. */
  litTime: number;
  /** Times a beam found the Wisp (entering a beam). */
  spotted: number;
  actions: ActionCounts;
}

export const noActions = (): ActionCounts => ({
  harvest: 0,
  swat: 0,
  shard: 0,
  husk: 0,
  seed: 0,
  feed: 0,
  transfer: 0,
  scatter: 0,
  failed: 0,
});

/** The stored log; null when storage can't be read (then this visit's attempts stay in memory). */
function load(): Run[] | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as Run[]) : [];
  } catch {
    return null;
  }
}

/** The log as last read or written; storage that can't be written keeps this visit's attempts here. */
let runs: Run[] = [];

/** Every logged attempt, oldest first (read again from storage: other tabs may have added some). */
export function allRuns(): readonly Run[] {
  runs = load() ?? runs;
  return runs;
}

/** Should this attempt be kept? Finished ones always; a quit only once something happened. */
export function worthLogging(run: Run): boolean {
  if (run.outcome !== 'quit') return true;
  const acted = Object.values(run.actions).some((n) => n > 0);
  return acted || run.time >= MIN_QUIT_SECONDS;
}

/** Adds an attempt to the log (rounding its times). */
export function logRun(run: Run): void {
  if (!worthLogging(run)) return;
  const r1 = (s: number) => Math.round(s * 10) / 10;
  const kept: Run = { ...run, time: r1(run.time), litTime: r1(run.litTime), relayTimes: run.relayTimes.map(r1) };
  // Read again first: another tab may have logged attempts since.
  save([...(load() ?? runs), kept]);
}

function save(next: Run[]): void {
  runs = next.slice(-MAX_RUNS);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(runs));
  } catch {
    // Storage full or blocked: the attempts last for this visit only.
  }
}

/** One attempt, the same in any copy of the log. */
const runKey = (r: Run) => `${r.started}|${r.code}|${r.outcome}|${r.time}`;

/** Does it look like an attempt (the fields the stats need)? */
function isRun(x: unknown): x is Run {
  const r = x as Run;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.code === 'string' &&
    typeof r.started === 'string' &&
    (r.outcome === 'won' || r.outcome === 'lost' || r.outcome === 'quit') &&
    typeof r.time === 'number' &&
    typeof r.stars === 'number' &&
    !!r.actions &&
    typeof r.actions === 'object'
  );
}

export type MergeResult = { ok: true; added: number; skipped: number; total: number } | { ok: false; reason: string };

/**
 * Merges the attempts of a downloaded play log (exportData) into `log`: attempts already there
 * are skipped, the rest join in time order. Pure, for tests; importLog stores the result.
 */
export function mergeLog(log: readonly Run[], data: unknown): { result: MergeResult; runs: Run[] } {
  const file = data as { format?: unknown; runs?: unknown };
  if (!file || file.format !== 'vantage-play-log' || !Array.isArray(file.runs)) {
    return { result: { ok: false, reason: 'not a Vantage play log (a file from “download data”)' }, runs: [...log] };
  }
  const seen = new Set(log.map(runKey));
  const fresh: Run[] = [];
  let skipped = 0;
  for (const r of file.runs) {
    if (!isRun(r) || seen.has(runKey(r))) {
      skipped++;
      continue;
    }
    seen.add(runKey(r));
    fresh.push({ ...r, actions: { ...noActions(), ...r.actions } });
  }
  const merged = [...log, ...fresh].sort((a, b) => a.started.localeCompare(b.started));
  return { result: { ok: true, added: fresh.length, skipped, total: merged.length }, runs: merged };
}

/** Adds the attempts of a downloaded play log to this browser's log. Best stars are left alone. */
export function importLog(data: unknown): MergeResult {
  const { result, runs: merged } = mergeLog(allRuns(), data);
  if (result.ok && result.added) save(merged);
  return result.ok ? { ...result, total: Math.min(result.total, MAX_RUNS) } : result;
}

/** What the stats screen shows for one level. */
export interface LevelStats {
  code: string;
  campaign: number | null;
  tier: number;
  par: number;
  tries: number;
  won: number;
  lost: number;
  quit: number;
  lostToBeam: number;
  lostToMoth: number;
  /** Wins over finished attempts (won + lost), null when none finished. */
  winRate: number | null;
  bestStars: number;
  /** Fastest win, most energy left on a win (null when never won in the log). */
  bestTime: number | null;
  bestEnergy: number | null;
  meanWinTime: number | null;
  /** Attempts until the first win (null when not won in the log). */
  triesToFirstWin: number | null;
  /** Mean energy lost per attempt, to beams and to Moths. */
  meanBurned: number;
  meanLeeched: number;
  /** Total game time on the level. */
  totalTime: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Per-level stats, campaign levels first in order, then other codes in the order first played.
 * `best` holds best stars by code (progress.ts): campaign levels won before the log existed
 * still show their stars, with no attempts.
 */
export function summarize(log: readonly Run[], best: Readonly<Record<string, number>>): LevelStats[] {
  const byCode = new Map<string, Run[]>();
  for (const r of log) {
    const list = byCode.get(r.code);
    if (list) list.push(r);
    else byCode.set(r.code, [r]);
  }
  const codes = [
    ...CAMPAIGN.map((s) => String(s.code)).filter((c) => byCode.has(c) || (best[c] ?? 0) > 0),
    ...[...byCode.keys()].filter((c) => !CAMPAIGN.some((s) => String(s.code) === c)),
  ];
  return codes.map((code) => {
    const rs = byCode.get(code) ?? [];
    const ci = CAMPAIGN.findIndex((s) => String(s.code) === code);
    const wins = rs.filter((r) => r.outcome === 'won');
    const lost = rs.filter((r) => r.outcome === 'lost');
    const firstWin = rs.findIndex((r) => r.outcome === 'won');
    return {
      code,
      campaign: ci >= 0 ? ci + 1 : null,
      tier: rs[0]?.tier ?? (ci >= 0 ? Math.floor(ci / LEVELS_PER_TIER) + 1 : 1),
      par: rs[0]?.par ?? (ci >= 0 ? CAMPAIGN[ci].par : 0),
      tries: rs.length,
      won: wins.length,
      lost: lost.length,
      quit: rs.length - wins.length - lost.length,
      lostToBeam: lost.filter((r) => r.cause === 'beam').length,
      lostToMoth: lost.filter((r) => r.cause === 'moth').length,
      winRate: wins.length + lost.length ? wins.length / (wins.length + lost.length) : null,
      bestStars: Math.max(best[code] ?? 0, ...rs.map((r) => r.stars)),
      bestTime: wins.length ? Math.min(...wins.map((r) => r.time)) : null,
      bestEnergy: wins.length ? Math.max(...wins.map((r) => r.energyEnd)) : null,
      meanWinTime: mean(wins.map((r) => r.time)),
      triesToFirstWin: firstWin >= 0 ? firstWin + 1 : null,
      meanBurned: mean(rs.map((r) => r.burned)) ?? 0,
      meanLeeched: mean(rs.map((r) => r.leeched)) ?? 0,
      totalTime: rs.reduce((a, r) => a + r.time, 0),
    };
  });
}

/**
 * The download: the attempts, a per-level summary, and what a level is made of (tiers,
 * campaign, rules), so the file reads on its own when tuning difficulty.
 */
export function exportData(build: string, best: Readonly<Record<string, number>>): unknown {
  const log = allRuns();
  return {
    format: 'vantage-play-log',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    build,
    notes: {
      times: 'seconds of game time; pauses and menus excluded',
      stars: `1 for the summit, 1 for ${ENERGY_STAR}+ energy left, 1 for finishing within par`,
      outcome: 'won | lost (cause: beam or moth) | quit (left the level, restarted, or closed the page)',
      tier: '1-based; levels per campaign tier: ' + LEVELS_PER_TIER,
      winRate: 'won / (won + lost); quits left out',
      bestStars: 'includes stars won before the play log existed (those have no attempts)',
    },
    rules: { energyStar: ENERGY_STAR, energy: ENERGY, beam: BEAM, ecology: ECOLOGY },
    tiers: TIERS.map((t, i) => ({ tier: i + 1, name: t.name, ...t.options })),
    campaign: CAMPAIGN.map((s, i) => ({
      level: i + 1,
      code: s.code,
      tier: Math.floor(i / LEVELS_PER_TIER) + 1,
      par: s.par,
      relays: s.relays,
      bestStars: best[String(s.code)] ?? 0,
    })),
    levels: summarize(log, best),
    runs: log,
  };
}

