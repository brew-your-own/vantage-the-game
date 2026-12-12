/**
 * Plans a level with the bot off the main thread (about half a second to a second), so the
 * level maker stays responsive. In: { id, code, options }. Out: { id, won, climbs }.
 */
import { solveLevel } from '../scripts/solver';
import type { WorldOptions } from './core/world';

export interface DifficultyRequest {
  id: number;
  code: number;
  options: WorldOptions;
}

export interface DifficultyReply {
  id: number;
  won: boolean;
  climbs: number;
}

self.onmessage = (e: MessageEvent<DifficultyRequest>) => {
  const { id, code, options } = e.data;
  const plan = solveLevel(code, options);
  const reply: DifficultyReply = { id, won: plan.won, climbs: plan.climbs.length };
  self.postMessage(reply);
};
