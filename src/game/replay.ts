import { applyIntent } from '../core/actions';
import { buildWorld, energyStarFor, specFromText } from '../core/levels';
import { type Move, parseMoves } from '../core/route';
import { SIM_DT, step } from '../core/sim';
import type { World } from '../core/world';
import type { Run } from '../storage/playLog';
import { EventBus, type GameEvent } from './events';
import { RunRecorder } from './runRecorder';

/** Watches a replay as it goes. */
export interface ReplayWatch {
  start?(world: World): void;
  /** Before a move is made: the world as the player saw it. */
  move?(world: World, move: Move): void;
  event?(world: World, event: GameEvent): void;
}

export interface Replay {
  /** The attempt as it played out this time. */
  run: Run;
  /** What came out differently from the log; empty when the replay is exact. */
  differences: string[];
}

/**
 * Plays a logged attempt again from its route, in the order the game does (main.ts: `act` and
 * `simulate`), and compares how it went with the log. It differs when the rules or the level
 * have changed since the build that played it. Null when it has no route, or its code can't be read.
 */
export function replayRun(logged: Run, watch: ReplayWatch = {}): Replay | null {
  const spec = specFromText(logged.code);
  const moves = logged.route && parseMoves(logged.route.moves);
  if (!spec || !logged.route || !moves) return null;
  const world = buildWorld(spec);
  let run: Run | null = null;
  const recorder = new RunRecorder((r) => {
    run = r;
  }, logged.build);
  const bus = new EventBus();
  bus.on(recorder.handlers);
  bus.on({ won: () => recorder.end('won'), lost: (e) => recorder.end('lost', e.cause) });
  const emit = (events: readonly GameEvent[]) => {
    for (const e of events) {
      watch.event?.(world, e);
      bus.emit(e);
    }
  };
  const differences: string[] = [];
  let steps = 0;
  const playTo = (n: number) => {
    for (; steps < n && world.status === 'playing'; steps++) {
      emit(step(world, SIM_DT));
      recorder.step(SIM_DT);
    }
  };

  recorder.start(world, spec, energyStarFor(world, spec), (logged.campaign ?? 0) - 1, new Date(logged.started));
  watch.start?.(world);
  for (const move of moves) {
    playTo(move.step);
    watch.move?.(world, move);
    const result = applyIntent(world, move.intent);
    recorder.action(move.intent, result);
    if (result.ok) emit(result.events);
    else {
      differences.push(`at ${(move.step * SIM_DT).toFixed(1)} s, ${move.intent.type} was refused: ${result.reason}`);
      break;
    }
  }
  if (!differences.length) playTo(logged.route.steps);
  recorder.end('quit');
  if (!run) return null;
  return { run, differences: [...differences, ...compare(logged, run)] };
}

/** The numbers an exact replay gives again. */
function compare(logged: Run, again: Run): string[] {
  const out: string[] = [];
  const check = (name: string, a: unknown, b: unknown) => {
    if (a !== b) out.push(`${name}: ${a} in the log, ${b} in the replay`);
  };
  check('outcome', logged.outcome, again.outcome);
  check('steps', logged.route?.steps, again.route?.steps);
  for (const k of ['energyEnd', 'energyPeak', 'burned', 'leeched', 'relaysDrained', 'spotted'] as const) check(k, logged[k], again[k]);
  return out;
}
