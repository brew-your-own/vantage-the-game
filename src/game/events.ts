import type { ActionEvent } from '../core/actions';
import type { SimEvent } from '../core/sim';

/** Everything that happens in a level: the player's actions and the simulation's steps. */
export type GameEvent = ActionEvent | SimEvent;
export type GameEventType = GameEvent['type'];
export type EventOf<T extends GameEventType> = Extract<GameEvent, { type: T }>;

/** A subscriber: a handler per event type it cares about. */
export type Handlers = { [T in GameEventType]?: (event: EventOf<T>) => void };

/**
 * Hands each game event to every subscriber (sound, music, the Keeper's voice, messages,
 * effects, the play log…), in the order they subscribed. The game loop only applies the
 * rules and emits what happened.
 */
export class EventBus {
  private readonly subscribers: Handlers[] = [];

  on(handlers: Handlers): void {
    this.subscribers.push(handlers);
  }

  emit(event: GameEvent): void {
    for (const s of this.subscribers) (s[event.type] as ((e: GameEvent) => void) | undefined)?.(event);
  }
}
