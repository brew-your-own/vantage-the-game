/**
 * Plans a level with the bot off the main thread (about half a second to a second), so the
 * level maker stays responsive. In: { id, code, options, dials }. Out: { id, won, climbs }.
 */
import { solveFrom } from '../../scripts/solver';
import type { Dials } from '../core/levelCode';
import { buildWorld } from '../core/levels';
import type { WorldOptions } from '../core/world';

export interface DifficultyRequest {
  id: number;
  code: number;
  options: WorldOptions;
  dials?: Dials;
}

export interface DifficultyReply {
  id: number;
  won: boolean;
  climbs: number;
}

self.onmessage = (e: MessageEvent<DifficultyRequest>) => {
  const { id, code, options, dials } = e.data;
  const plan = solveFrom(buildWorld({ code, options, dials }));
  const reply: DifficultyReply = { id, won: plan.won, climbs: plan.climbs.length };
  self.postMessage(reply);
};
