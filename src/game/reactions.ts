import { SCATTER_COST } from '../core/actions';
import type { World } from '../core/world';
import type { KeeperSpeech } from '../audio/keeperSpeech';
import type { Music } from '../audio/music/music';
import type { Sfx } from '../audio/sfx';
import type { Messages } from '../ui/messages';
import type { Handlers } from './events';

/** At or below this energy, the Keeper remarks on the fading Wisp instead. */
const LOW_ENERGY = 3;

/** Sound effects for game events. */
export function soundReactions(sfx: Sfx): Handlers {
  return {
    harvested: (e) => e.kind === 'moth' && sfx.play('swat'),
    placed: () => sfx.play('place'),
    fed: () => sfx.play('feed'),
    transferred: () => sfx.play('transfer'),
    scattered: () => sfx.play('scatter'),
    relayDrained: (e) => sfx.play(e.remaining > 0 ? 'relay' : 'dark'),
    won: () => sfx.play('win'),
    drained: () => sfx.play('drained'),
    leeched: () => sfx.play('leeched'),
    spireGrew: () => sfx.play('grew'),
    lost: () => sfx.play('lose'),
  };
}

/** The music's stingers for game events. */
export function musicReactions(music: Music): Handlers {
  return {
    harvested: (e) => e.kind === 'moth' && music.stinger('swat'),
    transferred: () => music.stinger('transfer'),
    scattered: () => music.stinger('scatter'),
    relayDrained: (e) => music.stinger(e.remaining > 0 ? 'relay' : 'dark'),
    won: () => music.stinger('win'),
    lost: () => music.stinger('lose'),
  };
}

/** The Keeper's taunts for game events. */
export function speechReactions(speech: KeeperSpeech, world: () => World): Handlers {
  const say = (trigger: Parameters<KeeperSpeech['say']>[0]) => speech.say(trigger, world().time);
  const low = () => world().player.energy <= LOW_ENERGY;
  return {
    harvested: (e) => e.kind === 'moth' && say('swat'),
    transferred: () => say('transfer'),
    scattered: () => say('scatter'),
    relayDrained: (e) => say(e.remaining > 0 ? 'relay' : 'dark'),
    won: () => say('won'),
    drained: () => say(low() ? 'lowEnergy' : 'burn'),
    leeched: () => say(low() ? 'lowEnergy' : 'leeched'),
    spotted: () => speech.sighting(world().time),
    lost: () => say('lost'),
  };
}

/** The message line for game events. */
export function messageReactions(messages: Messages): Handlers {
  const show = (text: string, error = false) => messages.show(text, { error });
  return {
    harvested: (e) => show(`+${e.energy} ${e.kind}`),
    placed: (e) => !e.scatter && show(`−${e.energy} ${e.kind}`),
    transferred: () => show('transferred'),
    scattered: () => show(`scattered! −${SCATTER_COST}`),
    relayDrained: (e) =>
      show(e.remaining > 0 ? `+${e.energy} relay drained · ${e.remaining} left` : 'the Keeper goes dark · take the summit'),
    drained: () => show('−1 the light burns', true),
    huskDrained: (e) => show(e.left > 0 ? `the Keeper drains a husk (${e.left} left)` : 'the Keeper consumed a husk'),
    leeched: () => show('−1 a moth feeds on you', true),
    spireGrew: (e) => show(`spire grew to level ${e.level}`),
  };
}
