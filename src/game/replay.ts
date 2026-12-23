import type { Move } from '../core/route';
import { SIM_DT } from '../core/sim';
import type { World } from '../core/world';
import type { Run } from '../storage/playLog';
import { EventBus, type GameEvent } from './events';
import { Playback } from './playback';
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
 * Plays a logged attempt again from its route (playback.ts), and compares how it went with the
 * log. It differs when the rules or the level have changed since the build that played it. Null
 * when it has no route, or its code can't be read.
 */
export function replayRun(logged: Run, watch: ReplayWatch = {}): Replay | null {
  const playback = Playback.of(logged);
  if (!playback) return null;
  const { world, spec } = playback;
  let run: Run | null = null;
  const recorder = new RunRecorder((r) => {
    run = r;
  }, logged.build);
  const bus = new EventBus();
  bus.on(recorder.handlers);
  bus.on({ won: () => recorder.end('won'), lost: (e) => recorder.end('lost', e.cause) });

  recorder.start(world, spec, playback.energyGoal, (logged.campaign ?? 0) - 1, new Date(logged.started));
  watch.start?.(world);
  while (!playback.over) {
    playback.advance({
      move: watch.move,
      moved: (intent, result) => recorder.action(intent, result),
      event: (w, e) => {
        watch.event?.(w, e);
        bus.emit(e);
      },
      stepped: () => recorder.step(SIM_DT),
    });
  }
  recorder.end('quit');
  if (!run) return null;
  return { run, differences: [...(playback.refused ? [playback.refused] : []), ...compare(logged, run)] };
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
