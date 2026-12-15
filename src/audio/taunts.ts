import { Rng } from '../core/rng';

/** Game moments the Keeper may comment on. Pure: no speech or timing APIs here. */
export type TauntTrigger =
  | 'start'
  | 'firstSight'
  | 'spotted'
  | 'burn'
  | 'leeched'
  | 'lowEnergy'
  | 'relay'
  | 'dark'
  | 'scatter'
  | 'swat'
  | 'transfer'
  | 'lost'
  | 'won';

/**
 * One spoken line. `id` is stable and names its recording, voice/<id>.mp3: change the text
 * freely, but keep the id unless the recording is redone. `say`, when given, is what the
 * recording is read from instead of `text`: the same words plus delivery cues in brackets
 * (ElevenLabs audio tags, such as [sad laugh]), which the subtitle leaves out.
 */
export interface Line {
  id: string;
  text: string;
  say?: string;
}

export const TAUNTS: Record<TauntTrigger, readonly Line[]> = {
  start: [
    {
      id: 'start-another-little-light',
      text: 'Another little light. Climb, if you can.',
      say: '[weary] Another little light. [chuckles] Climb, if you can.',
    },
    {
      id: 'start-thousand-turns',
      text: 'I have watched this land for a thousand turns. Come.',
      say: '[slowly] I have watched this land for a thousand turns. [whispers] Come.',
    },
    { id: 'start-small-and-patient', text: 'You are small, and I am patient.', say: '[calm] You are small... and I am patient.' },
    { id: 'start-every-light', text: 'Every light ends up in my lamp.', say: '[menacing] Every light ends up in my lamp.' },
  ],
  firstSight: [{ id: 'first-sight', text: 'I see you now… you are going to die!', say: 'I see you now [sad laugh] you are going to die!' }],
  spotted: [
    { id: 'spotted-there-you-are', text: 'There you are.', say: '[pleased] There you are.' },
    { id: 'spotted-i-see-you', text: 'I see you.', say: '[whispers] I see you.' },
    { id: 'spotted-found-you', text: 'Found you.', say: '[chuckles] Found you.' },
    { id: 'spotted-stand-still', text: 'Stand still. Let me look at you.', say: '[softly] Stand still. [menacing] Let me look at you.' },
    { id: 'spotted-light-finds-everyone', text: 'The light finds everyone.', say: '[calm] The light finds everyone.' },
  ],
  burn: [
    { id: 'burn-your-warmth', text: 'Your warmth is mine.', say: '[hungrily] Your warmth is mine.' },
    { id: 'burn-a-little-longer', text: 'Burn a little longer.', say: '[whispers] Burn... a little longer.' },
    { id: 'burn-give-it-to-me', text: 'Give it to me.', say: '[demanding] Give it to me.' },
    { id: 'burn-feel-that', text: 'Feel that? That is me.', say: 'Feel that? [laughs softly] That is me.' },
  ],
  leeched: [
    { id: 'leeched-moths-hungry', text: 'My moths are hungry.', say: '[amused] My moths are hungry.' },
    { id: 'leeched-feed-them', text: 'Feed them.', say: '[whispers] Feed them.' },
    { id: 'leeched-even-the-moths', text: 'Even the moths want you.', say: '[mocking] Even the moths want you.' },
  ],
  lowEnergy: [
    { id: 'low-energy-fading', text: 'You are fading.', say: '[softly] You are fading.' },
    { id: 'low-energy-so-dim', text: 'So dim now.', say: '[sighs] So dim now.' },
    { id: 'low-energy-almost-out', text: 'Almost out, little light.', say: '[mockingly tender] Almost out, little light.' },
    {
      id: 'low-energy-barely-see-you',
      text: 'I can barely see you. Soon, not at all.',
      say: 'I can barely see you. [whispers] Soon, not at all.',
    },
  ],
  relay: [
    { id: 'relay-leave-them-alone', text: 'Leave my Relays alone.', say: '[angry] Leave my Relays alone.' },
    { id: 'relay-you-take', text: 'You take what is mine.', say: '[growls] You take what is mine.' },
    { id: 'relay-one-less', text: 'One less. It changes nothing.', say: '[scoffs] One less. It changes nothing.' },
    { id: 'relay-thief', text: 'Thief.', say: '[hisses] Thief.' },
    { id: 'relay-i-felt-that', text: 'I felt that.', say: '[pained] I felt that.' },
  ],
  dark: [
    { id: 'dark-still-here', text: 'Dark. But I am still here.', say: '[shaken] Dark. [menacing] But I am still here.' },
    {
      id: 'dark-face-me',
      text: 'You put out my lamp. Now come and face me.',
      say: '[angry] You put out my lamp. [low, menacing] Now come and face me.',
    },
    { id: 'dark-blind', text: 'Blind. Not beaten.', say: '[defiant] Blind. Not beaten.' },
  ],
  scatter: [
    { id: 'scatter-run', text: 'Run, little light.', say: '[laughs] Run, little light.' },
    { id: 'scatter-all-you-like', text: 'Scatter all you like.', say: '[mocking] Scatter all you like.' },
    { id: 'scatter-wastes-you', text: 'Running only wastes you.', say: '[sighs] Running only wastes you.' },
  ],
  swat: [
    { id: 'swat-that-moth', text: 'That moth was mine.', say: '[annoyed] That moth was mine.' },
    { id: 'swat-cruel', text: 'Cruel little light.', say: '[sad] Cruel little light.' },
  ],
  transfer: [
    { id: 'transfer-new-shell', text: 'A new shell. The same light.', say: '[dry] A new shell. The same light.' },
    { id: 'transfer-higher', text: 'Higher and higher.', say: '[mocking] Higher and higher.' },
    { id: 'transfer-i-see-where', text: 'I see where you went.', say: '[whispers] I see where you went.' },
    { id: 'transfer-climbing', text: 'Climbing, are we?', say: '[amused] Climbing, are we?' },
  ],
  lost: [
    { id: 'lost-your-light', text: 'Your light is mine.', say: '[satisfied] Your light is mine.' },
    { id: 'lost-gone', text: 'Gone. As they all go.', say: '[sighs] Gone. As they all go.' },
    { id: 'lost-rest-now', text: 'Rest now, in my lamp.', say: '[whispers] Rest now, in my lamp.' },
  ],
  won: [
    { id: 'won-take-it', text: 'The summit. Take it, then.', say: '[bitter] The summit. Take it, then.' },
    { id: 'won-you-climbed', text: 'So. You climbed.', say: '[exhales] So. You climbed.' },
    { id: 'won-your-turn', text: 'Watch well. It is your turn.', say: '[weary] Watch well. [whispers] It is your turn.' },
  ],
};

/** When each trigger fires, for the voice docs and the lines panel. */
export const TRIGGER_NOTES: Record<TauntTrigger, string> = {
  start: 'a level starts',
  firstSight: 'the beam finds the Wisp for the first time in a level (only once)',
  spotted: 'the beam finds the Wisp again',
  burn: 'the beam drains the Wisp',
  leeched: 'a Moth feeds on the Wisp',
  lowEnergy: 'the Wisp loses energy while low',
  relay: 'the Wisp drains a Relay (not the last)',
  dark: 'the last Relay is drained: the lamp goes out',
  scatter: 'the Wisp scatters',
  swat: 'the Wisp harvests a Moth',
  transfer: 'the Wisp transfers into a Husk',
  lost: 'the level is lost',
  won: 'the level is won',
};

/** Seconds before the same trigger may speak again. */
export const COOLDOWN: Record<TauntTrigger, number> = {
  start: 0,
  firstSight: 0,
  spotted: 20,
  burn: 25,
  leeched: 25,
  lowEnergy: 40,
  relay: 0,
  dark: 0,
  scatter: 15,
  swat: 20,
  transfer: 30,
  lost: 0,
  won: 0,
};

/** Chance a trigger speaks when allowed (frequent events stay occasional). */
export const CHANCE: Record<TauntTrigger, number> = {
  start: 1,
  firstSight: 1,
  spotted: 0.8,
  burn: 0.35,
  leeched: 0.5,
  lowEnergy: 1,
  relay: 0.9,
  dark: 1,
  scatter: 0.6,
  swat: 0.5,
  transfer: 0.3,
  lost: 1,
  won: 1,
};

/** Story beats: always speak, interrupting whatever is being said. */
export const PRIORITY: ReadonlySet<TauntTrigger> = new Set(['firstSight', 'dark', 'lost', 'won']);

/** Minimum gap (seconds) between any two non-priority taunts. */
export const GAP = 7;

export interface Taunt {
  line: Line;
  interrupt: boolean;
}

/**
 * Decides when the Keeper speaks and what it says: global gap, per-trigger cooldown and
 * chance, and never the same line twice in a row for a trigger. Deterministic per seed.
 */
export class TauntDirector {
  private rng: Rng;
  private lastAny = -Infinity;
  private lastBy = new Map<TauntTrigger, number>();
  private lastLine = new Map<TauntTrigger, string>();

  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0x7a17);
  }

  /** `now` is the level clock in seconds. Returns the line to say, or null to stay silent. */
  pick(trigger: TauntTrigger, now: number): Taunt | null {
    const priority = PRIORITY.has(trigger);
    if (!priority) {
      if (now - this.lastAny < GAP) return null;
      if (now - (this.lastBy.get(trigger) ?? -Infinity) < COOLDOWN[trigger]) return null;
      if (this.rng.next() >= CHANCE[trigger]) return null;
    }
    const lines = TAUNTS[trigger];
    const prev = this.lastLine.get(trigger);
    const pool = lines.length > 1 ? lines.filter((l) => l.id !== prev) : lines;
    const line = this.rng.pick(pool);
    this.lastAny = now;
    this.lastBy.set(trigger, now);
    this.lastLine.set(trigger, line.id);
    return { line, interrupt: priority };
  }
}
