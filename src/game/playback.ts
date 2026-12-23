import { type ActionResult, type Intent, applyIntent } from '../core/actions';
import { type LevelSpec, buildWorld, energyStarFor, specFromText } from '../core/levels';
import { type Move, parseMoves } from '../core/route';
import { SIM_DT, step } from '../core/sim';
import type { World } from '../core/world';
import type { Run } from '../storage/playLog';
import type { GameEvent } from './events';

/** Watches an attempt as it plays again. */
export interface PlaybackWatch {
  /** Before a move is made: the world as the player saw it. */
  move?(world: World, move: Move): void;
  /** After a move, before its events. */
  moved?(intent: Intent, result: ActionResult): void;
  event?(world: World, event: GameEvent): void;
  /** After each simulation step and its events. */
  stepped?(): void;
}

/** Steps between the copies of the world kept to go back to (10 s of play). */
const SNAPSHOT_STEPS = Math.round(10 / SIM_DT);

/** A copy of the world as it stands. The land never changes during a level, so copies share it. */
function copyWorld(world: World): World {
  const { terrain, ...rest } = world;
  return { ...structuredClone(rest), terrain };
}

/** Can this attempt be played back? It needs its route, and a code that reads as a level. */
export function canPlayBack(run: Run): boolean {
  return !!run.route && parseMoves(run.route.moves) !== null && specFromText(run.code) !== null;
}

/**
 * A logged attempt playing again from its route, step by step, in the order the game does
 * (main.ts: `act` and `simulate`). It can jump to any moment. Going back swaps `world` for
 * a copy kept on the way, so read `world` again after `seek`.
 */
export class Playback {
  world: World;
  /** Simulation steps played so far, out of `total`. */
  steps = 0;
  /** Why it can't go on: a move the rules refused (they have changed since the attempt). */
  refused: string | null = null;
  readonly total: number;
  /** Energy to hold at the summit for the energy star. */
  readonly energyGoal: number;
  /** The next move to make. */
  private next = 0;
  private readonly snapshots: { steps: number; next: number; world: World }[] = [];

  private constructor(
    readonly run: Run,
    readonly spec: LevelSpec,
    private readonly moves: readonly Move[],
    steps: number,
  ) {
    this.total = steps;
    this.world = buildWorld(spec);
    this.energyGoal = energyStarFor(this.world, spec);
    this.keep();
  }

  /** Null when the attempt has no route, or its code can't be read. */
  static of(run: Run): Playback | null {
    const spec = specFromText(run.code);
    const moves = run.route && parseMoves(run.route.moves);
    return spec && run.route && moves ? new Playback(run, spec, moves, run.route.steps) : null;
  }

  /** Nothing left to play: the attempt ended here, or can't go on. */
  get over(): boolean {
    if (this.refused !== null) return true;
    return this.next >= this.moves.length && (this.steps >= this.total || this.world.status !== 'playing');
  }

  /** Makes the moves due now, then plays one simulation step. */
  advance(watch: PlaybackWatch = {}): void {
    const { world } = this;
    const emit = (events: readonly GameEvent[]) => {
      for (const e of events) watch.event?.(world, e);
    };
    while (this.next < this.moves.length) {
      const move = this.moves[this.next];
      if (move.step > this.steps && world.status === 'playing') break;
      this.next++;
      watch.move?.(world, move);
      const result = applyIntent(world, move.intent);
      watch.moved?.(move.intent, result);
      if (!result.ok) {
        this.refused = `at ${(move.step * SIM_DT).toFixed(1)} s, ${move.intent.type} was refused: ${result.reason}`;
        return;
      }
      emit(result.events);
    }
    if (this.over || world.status !== 'playing') return;
    emit(step(world, SIM_DT));
    this.steps++;
    watch.stepped?.();
    if (this.steps % SNAPSHOT_STEPS === 0) this.keep();
  }

  /** Jumps to a moment (in steps), without telling anyone what happens on the way. */
  seek(steps: number): void {
    const to = Math.max(0, Math.min(this.total, Math.round(steps)));
    // From the last copy before it, unless playing on from here is shorter.
    const from = this.snapshots.filter((s) => s.steps <= to).pop() ?? this.snapshots[0];
    if (to < this.steps || from.steps > this.steps) {
      this.world = copyWorld(from.world);
      this.steps = from.steps;
      this.next = from.next;
      this.refused = null;
    }
    // At the very end, the moves made after the last step count too (taking the summit).
    while (!this.over && (this.steps < to || to === this.total)) this.advance();
  }

  private keep(): void {
    if (this.steps <= (this.snapshots[this.snapshots.length - 1]?.steps ?? -1)) return;
    this.snapshots.push({ steps: this.steps, next: this.next, world: copyWorld(this.world) });
  }
}

/** The attempt to watch for a level: its best win that has a route (most stars, then the fastest). */
export function bestPlayback(runs: readonly Run[], code: string): Run | null {
  let best: Run | null = null;
  for (const r of runs) {
    if (r.code !== code || r.outcome !== 'won' || !canPlayBack(r)) continue;
    if (!best || r.stars > best.stars || (r.stars === best.stars && r.time < best.time)) best = r;
  }
  return best;
}
