import { type Settings, saveSettings } from '../storage/settings';
import { Music } from './music/music';
import { Sfx } from './sfx';
import { KeeperVoice } from './voice';

/**
 * The game's sound: effects, music and the Keeper's voice, set up from the player's settings
 * and kept in step with them. Browsers start audio only after a click or a key, so nothing
 * plays until `unlock()`.
 */
export class GameAudio {
  readonly sfx = new Sfx();
  readonly music = new Music();
  readonly voice = new KeeperVoice();
  private unlockedYet = false;
  /** The seed of the music playing (a level's code, or the title's). */
  private musicSeed: number;

  constructor(
    private readonly settings: Settings,
    firstMusic: number,
  ) {
    this.musicSeed = firstMusic;
    this.sfx.muted = settings.muted;
    this.music.enabled = settings.music;
    this.voice.enabled = settings.voice;
    this.voice.muted = settings.muted;
  }

  /** True once a user gesture has started audio (the Keeper keeps quiet until then). */
  get unlocked(): boolean {
    return this.unlockedYet;
  }

  /** Starts audio on a user gesture; the music joins once the context exists. */
  unlock(): void {
    this.unlockedYet = true;
    this.sfx.unlock();
    const out = this.sfx.output;
    if (out && !this.music.attached) {
      this.music.attach(out.ctx, out.out);
      this.music.start(this.musicSeed);
    }
  }

  /** Plays the music for `seed` (from the start, if audio is running yet). */
  startMusic(seed: number): void {
    this.musicSeed = seed;
    this.music.start(seed);
  }

  /** Music on or off, saved. Returns whether it is now on. */
  toggleMusic(): boolean {
    this.music.enabled = !this.music.enabled;
    this.settings.music = this.music.enabled;
    saveSettings(this.settings);
    return this.music.enabled;
  }

  /** The Keeper's voice on or off, saved. Returns whether it is now on. */
  toggleVoice(): boolean {
    this.settings.voice = !this.settings.voice;
    this.voice.enabled = this.settings.voice;
    saveSettings(this.settings);
    return this.settings.voice;
  }

  /** Sound off or on (the effects and the voice), saved. Returns whether it is now muted. */
  toggleMute(): boolean {
    this.sfx.muted = !this.sfx.muted;
    this.voice.muted = this.sfx.muted;
    if (this.sfx.muted) this.voice.stop();
    this.settings.muted = this.sfx.muted;
    saveSettings(this.settings);
    return this.sfx.muted;
  }
}
