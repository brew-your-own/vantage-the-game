import { CAMPAIGN, LEVELS_PER_TIER, PAR, TIERS } from '../core/levels';
import { BEAM, ECOLOGY, SEARCH } from '../core/constants';
import { type Route, isRoute } from '../core/route';
import { ENERGY } from '../core/world';

/**
 * Every attempt at a level, kept in this browser: how it ended, how long it took, where the
 * energy went and what the player did. The stats screen reads it, and it downloads as JSON
 * for tuning the levels and their difficulty. The tutorial is not logged.
 */
const KEY = 'vantage.plays.v1';
/** Oldest attempts are dropped past this many (a few hundred KB at most). */
const MAX_RUNS = 2000;
/** Routes are kept for this many of the latest attempts, and for each level's best win. */
const MAX_ROUTES = 100;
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
  /** Energy to hold at the summit for the energy star (from v1.7.0; 10 before). */
  energyGoal?: number;
  energyEnd: number;
  energyPeak: number;
  /** Energy taken by beams, and by Moths. */
  burned: number;
  leeched: number;
  /** The beam energy split by whose beam took it (from v1.7.0). */
  burnedBy?: { keeper: number; relay: number };
  /** Seconds lit by the Keeper's beam, and by Relay beams (both at once counts in each; from v1.7.0). */
  litBy?: { keeper: number; relay: number };
  /** Times a hunting Keeper started searching where it lost the Wisp, and found it again doing so (from v1.7.0). */
  searches?: number;
  refound?: number;
  relays: number;
  relaysDrained: number;
  /** Game time each Relay was drained at, in order. */
  relayTimes: number[];
  /** Seconds spent inside a beam. */
  litTime: number;
  /** Times a beam found the Wisp (entering a beam). */
  spotted: number;
  actions: ActionCounts;
  /** Refused actions by what was tried and why, e.g. "husk: out of sight" (from v1.7.0). */
  refusals?: Record<string, number>;
  /** Every action and when, to play the attempt again (npm run replay); older attempts lose theirs (trimRoutes). */
  route?: Route;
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
    // Drops anything stored before imports were checked that the stats screen can't show.
    return Array.isArray(parsed) ? parsed.filter(isRun) : [];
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
  const kept: Run = {
    ...run,
    time: r1(run.time),
    litTime: r1(run.litTime),
    relayTimes: run.relayTimes.map(r1),
    ...(run.litBy ? { litBy: { keeper: r1(run.litBy.keeper), relay: r1(run.litBy.relay) } } : {}),
  };
  // Read again first: another tab may have logged attempts since.
  save([...(load() ?? runs), kept]);
}

const withoutRoute = ({ route: _, ...run }: Run): Run => run;

/**
 * Drops the routes not worth their space (about 2 KB for a long attempt): all but the last
 * `keep` attempts', and each level's best win (most stars, then the fastest).
 */
export function trimRoutes(log: readonly Run[], keep = MAX_ROUTES): Run[] {
  const best = new Map<string, Run>();
  for (const r of log) {
    if (r.outcome !== 'won' || !r.route) continue;
    const b = best.get(r.code);
    if (!b || r.stars > b.stars || (r.stars === b.stars && r.time < b.time)) best.set(r.code, r);
  }
  return log.map((r, i) => (!r.route || i >= log.length - keep || best.get(r.code) === r ? r : withoutRoute(r)));
}

function save(next: Run[]): void {
  runs = trimRoutes(next.slice(-MAX_RUNS));
  try {
    window.localStorage.setItem(KEY, JSON.stringify(runs));
  } catch {
    // Storage full: the attempts matter more than their routes.
    try {
      window.localStorage.setItem(KEY, JSON.stringify(runs.map(withoutRoute)));
    } catch {
      // Still full, or blocked: the attempts last for this visit only.
    }
  }
}

/** One attempt, the same in any copy of the log. */
const runKey = (r: Run) => `${r.started}|${r.code}|${r.outcome}|${r.time}`;

/** A level code as the log stores it: digits, maybe a dash and dials (a letter and a digit each). */
const LOGGED_CODE = /^\d+(?:-(?:[a-z]\d)*)?$/;

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/**
 * Is it an attempt, with every field the stats screen shows of the right type? Logs come
 * from files anyone can edit, and what is kept here is shown again on every visit, so
 * anything else is refused.
 */
export function isRun(x: unknown): x is Run {
  const r = x as Run;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.code === 'string' &&
    LOGGED_CODE.test(r.code) &&
    (r.campaign === null || (Number.isInteger(r.campaign) && r.campaign > 0)) &&
    Number.isInteger(r.tier) &&
    r.tier > 0 &&
    typeof r.started === 'string' &&
    (r.outcome === 'won' || r.outcome === 'lost' || r.outcome === 'quit') &&
    (r.cause === undefined || r.cause === 'beam' || r.cause === 'moth') &&
    Number.isInteger(r.stars) &&
    r.stars >= 0 &&
    r.stars <= 3 &&
    [r.time, r.par, r.energyEnd, r.burned, r.leeched, r.relays, r.relaysDrained].every(isCount) &&
    !!r.actions &&
    typeof r.actions === 'object' &&
    (r.route === undefined || isRoute(r.route))
  );
}

export type MergeResult = { ok: true; added: number; skipped: number; total: number } | { ok: false; reason: string };

/**
 * Merges the attempts of a downloaded play log (exportData) into `log`: attempts already there
 * are skipped, the rest join in time order. Pure, for tests; importLog stores the result.
 */
export function mergeLog(log: readonly Run[], data: unknown): { result: MergeResult; runs: Run[] } {
  const file = data as { format?: unknown; runs?: unknown };
  if (file?.format !== 'vantage-play-log' || !Array.isArray(file.runs)) {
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

/**
 * Best stars by level code in a downloaded play log: its bestStars (from v1.7.0), else its
 * campaign list's, and the stars of every attempt in it. Empty for anything else.
 */
export function starsInFile(data: unknown): Record<string, number> {
  const file = data as { format?: unknown; bestStars?: unknown; campaign?: unknown; runs?: unknown };
  const best: Record<string, number> = {};
  if (file?.format !== 'vantage-play-log') return best;
  const add = (code: unknown, n: unknown) => {
    if ((typeof code !== 'string' && typeof code !== 'number') || !LOGGED_CODE.test(String(code))) return;
    if (typeof n !== 'number' || !(n > 0)) return;
    best[String(code)] = Math.max(best[String(code)] ?? 0, Math.min(3, Math.floor(n)));
  };
  if (file.bestStars && typeof file.bestStars === 'object') {
    for (const [code, n] of Object.entries(file.bestStars)) add(code, n);
  }
  if (Array.isArray(file.campaign)) for (const c of file.campaign) add(c?.code, c?.bestStars);
  if (Array.isArray(file.runs)) for (const r of file.runs) if (isRun(r)) add(r.code, r.stars);
  return best;
}

/** Adds the attempts of a downloaded play log to this browser's log (its stars: mergeBest in progress.ts). */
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
      stars:
        "1 for the summit, 1 for holding energyGoal at the summit (the tier's energyShare of the island's total energy, " +
        'which play never changes), 1 for finishing within par. Before v1.7.0: energy star at 10, par 120 + 60 s per Relay',
      par: 'seconds + seconds per Relay, by tier (tiers[].par); v1.7.0: tiers I-II 45 + 25 s, III 30 + 25 s, IV-V 20 + 20 s',
      hunting:
        'from v1.7.0, tiers with searchTime: the Keeper searches where it lost the Wisp for that many seconds, ' +
        'its beam fades by keeperFade as Relays are drained (1: fully, 0: not at all), and relayLampsHold Relay beams hold the Wisp',
      refusals: 'refused actions by what was tried and why (from v1.7.0); actions.failed counts them all',
      beams:
        'from v1.7.0: burnedBy and litBy split the beam drain and lit seconds between the Keeper and Relay beams; ' +
        'searches counts the hunting Keeper starting a search, refound the searches that caught the Wisp again',
      route:
        'every action done and the simulation step it came after (20 steps a second), e.g. 1410h212: h harvest or drain, ' +
        's shard, k husk, e seed, f feed, t transfer, c scatter, then the tile; kept for the latest attempts and each ' +
        "level's best win. npm run replay plays them again",
      outcome: 'won | lost (cause: beam or moth) | quit (left the level, restarted, or closed the page)',
      tier: `1-based; levels per campaign tier: ${LEVELS_PER_TIER}`,
      winRate: 'won / (won + lost); quits left out',
      bestStars: 'includes stars won before the play log existed (those have no attempts)',
    },
    rules: { energy: ENERGY, beam: BEAM, search: SEARCH, ecology: ECOLOGY },
    tiers: TIERS.map((t, i) => ({ tier: i + 1, name: t.name, energyShare: t.energyShare, par: t.par ?? PAR, ...t.options })),
    campaign: CAMPAIGN.map((s, i) => ({
      level: i + 1,
      code: s.code,
      tier: Math.floor(i / LEVELS_PER_TIER) + 1,
      par: s.par,
      relays: s.options.relays,
      bestStars: best[String(s.code)] ?? 0,
    })),
    levels: summarize(log, best),
    /** Best stars by level code, campaign and free levels alike: loading the file merges them. */
    bestStars: best,
    runs: log,
  };
}
