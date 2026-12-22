import type { ActionResult, Intent } from '../core/actions';
import { type LevelSpec, levelCodeOf, starsFor, tierOfSpec } from '../core/levels';
import { type Move, formatMove } from '../core/route';
import { type LossCause, SIM_DT } from '../core/sim';
import type { World } from '../core/world';
import { type Outcome, type Run, logRun, noActions } from '../storage/playLog';
import type { Handlers } from './events';

/** What was tried, for the refusal counts: harvest, shard, husk, seed, feed, transfer or scatter. */
const intentName = (intent: Intent) => (intent.type === 'place' ? intent.kind : intent.type);

/** Simulation steps played so far. */
const stepsOf = (world: World) => Math.round(world.time / SIM_DT);

/**
 * Records the attempt being played for the play log (playLog.ts): it starts with a level,
 * counts actions, beams and Moths as they happen, keeps its route, and is logged when the attempt ends
 * (won, lost or left). The tutorial and the title screen aren't recorded.
 */
export class RunRecorder {
  private run: Run | null = null;
  private world: World | null = null;
  private spec: LevelSpec | null = null;
  private moves: Move[] = [];

  /** `log` stores a finished attempt (the browser's play log by default). */
  constructor(
    private readonly log: (run: Run) => void = logRun,
    private readonly build = '',
  ) {}

  /** The attempt being recorded, if any (read-only use: tests, the dev console). */
  get current(): Readonly<Run> | null {
    return this.run;
  }

  /** Starts recording an attempt at a level; `campaign` is its campaign index, or -1. */
  start(world: World, spec: LevelSpec, energyGoal: number, campaign: number, started = new Date()): void {
    const energy = world.player.energy;
    this.world = world;
    this.spec = spec;
    this.moves = [];
    this.run = {
      code: levelCodeOf(spec),
      campaign: campaign >= 0 ? campaign + 1 : null,
      tier: Math.max(0, tierOfSpec(spec)) + 1,
      build: this.build,
      started: started.toISOString(),
      outcome: 'quit',
      time: 0,
      par: spec.par,
      stars: 0,
      energyStart: energy,
      energyGoal,
      energyEnd: energy,
      energyPeak: energy,
      burned: 0,
      leeched: 0,
      burnedBy: { keeper: 0, relay: 0 },
      litBy: { keeper: 0, relay: 0 },
      searches: 0,
      refound: 0,
      relays: world.relays.length,
      relaysDrained: 0,
      relayTimes: [],
      litTime: 0,
      spotted: 0,
      actions: noActions(),
      refusals: {},
    };
  }

  /** Ends the attempt being recorded, if any, and logs it. */
  end(outcome: Outcome, cause?: LossCause): void {
    const { run, world, spec } = this;
    if (!run || !world || !spec) return;
    run.outcome = outcome;
    if (cause) run.cause = cause;
    run.time = world.time;
    run.energyEnd = world.player.energy;
    run.energyPeak = Math.max(run.energyPeak, world.player.energy);
    run.stars = starsFor(world, spec);
    run.route = { moves: this.moves.map(formatMove).join(' '), steps: stepsOf(world) };
    this.run = null;
    this.log(run);
  }

  /** Counts an action the player tried, done or refused. */
  action(intent: Intent, result: ActionResult): void {
    const { run, world } = this;
    if (!run || !world) return;
    run.energyPeak = Math.max(run.energyPeak, world.player.energy);
    if (result.ok) this.moves.push({ step: stepsOf(world), intent });
    if (!result.ok) {
      run.actions.failed++;
      const key = `${intentName(intent)}: ${result.reason}`;
      run.refusals = { ...run.refusals, [key]: (run.refusals?.[key] ?? 0) + 1 };
    } else if (intent.type === 'harvest') {
      const swat = result.events.some((e) => e.type === 'harvested' && e.kind === 'moth');
      run.actions[swat ? 'swat' : 'harvest']++;
    } else if (intent.type === 'place') {
      if (intent.kind === 'shard' || intent.kind === 'husk' || intent.kind === 'seed') run.actions[intent.kind]++;
    } else run.actions[intent.type]++;
  }

  /** After each simulation step: time spent in beams, and the most energy held. */
  step(dt: number): void {
    const { run, world } = this;
    if (!run || !world) return;
    run.energyPeak = Math.max(run.energyPeak, world.player.energy);
    if (world.status !== 'playing') return;
    const keeper = world.lamps.some((l) => l.source.kind === 'keeper' && l.lit);
    const relay = world.lamps.some((l) => l.source.kind === 'relay' && l.lit);
    if (keeper || relay) run.litTime += dt;
    if (run.litBy) {
      if (keeper) run.litBy.keeper += dt;
      if (relay) run.litBy.relay += dt;
    }
  }

  /** The events it counts. */
  readonly handlers: Handlers = {
    drained: (e) => {
      if (!this.run) return;
      this.run.burned += e.energy;
      if (this.run.burnedBy) this.run.burnedBy[e.by] += e.energy;
    },
    leeched: () => {
      if (this.run) this.run.leeched++;
    },
    spotted: () => {
      if (this.run) this.run.spotted++;
    },
    searchStarted: () => {
      if (this.run) this.run.searches = (this.run.searches ?? 0) + 1;
    },
    refound: () => {
      if (this.run) this.run.refound = (this.run.refound ?? 0) + 1;
    },
    relayDrained: () => {
      if (!this.run || !this.world) return;
      this.run.relaysDrained++;
      this.run.relayTimes.push(this.world.time);
    },
  };
}
