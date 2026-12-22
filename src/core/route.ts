import type { Intent } from './actions';

/**
 * A route: every action of an attempt and when it was taken. The simulation runs in fixed
 * steps from a seed, so the level's code and its route play the whole attempt again
 * (src/game/replay.ts), as long as the rules haven't changed since.
 */
export interface Route {
  /**
   * The actions done, in order, as text: "1410h212 1422k88" is a harvest on tile 212 after
   * 1,410 steps, then a Husk on tile 88 after 1,422 (letters: OPS). Refused ones change
   * nothing, so they are left out.
   */
  moves: string;
  /** Steps played until the attempt ended. */
  steps: number;
}

export interface Move {
  /** Steps played before the action. */
  step: number;
  intent: Intent;
}

/** Harvest, Shard, husK, sEed, Feed, Transfer, sCatter (which takes no tile). */
const OPS = {
  h: (cell: number): Intent => ({ type: 'harvest', cell }),
  s: (cell: number): Intent => ({ type: 'place', cell, kind: 'shard' }),
  k: (cell: number): Intent => ({ type: 'place', cell, kind: 'husk' }),
  e: (cell: number): Intent => ({ type: 'place', cell, kind: 'seed' }),
  f: (cell: number): Intent => ({ type: 'feed', cell }),
  t: (cell: number): Intent => ({ type: 'transfer', cell }),
  c: (): Intent => ({ type: 'scatter' }),
};
type Op = keyof typeof OPS;

const MOVE = /^(\d+)(?:([hskeft])(\d+)|(c))$/;

function opOf(intent: Intent): Op {
  switch (intent.type) {
    case 'harvest':
      return 'h';
    case 'place':
      return intent.kind === 'shard' ? 's' : intent.kind === 'husk' ? 'k' : 'e';
    case 'feed':
      return 'f';
    case 'transfer':
      return 't';
    case 'scatter':
      return 'c';
  }
}

export function formatMove({ step, intent }: Move): string {
  return `${step}${opOf(intent)}${intent.type === 'scatter' ? '' : intent.cell}`;
}

/** A route's moves, or null if its text isn't one (a log can come from a file anyone can edit). */
export function parseMoves(moves: string): Move[] | null {
  if (!moves) return [];
  const out: Move[] = [];
  for (const text of moves.split(' ')) {
    const m = MOVE.exec(text);
    if (!m) return null;
    const step = Number(m[1]);
    if (step < (out[out.length - 1]?.step ?? 0)) return null;
    out.push({ step, intent: OPS[(m[2] ?? m[4]) as Op](Number(m[3])) });
  }
  return out;
}

export function isRoute(x: unknown): x is Route {
  const r = x as Route;
  return (
    !!r && typeof r === 'object' && Number.isInteger(r.steps) && r.steps >= 0 && typeof r.moves === 'string' && parseMoves(r.moves) !== null
  );
}
