import { type TauntTrigger, TauntDirector } from './taunts';
import type { KeeperVoice } from './voice';

/** Seconds to show a subtitle: roughly reading pace, at least 2.5 s. */
const subtitleTime = (text: string) => Math.max(2.5, 1 + text.length * 0.07);

/**
 * The Keeper's taunts: picks a line for a game moment (TauntDirector), speaks it (KeeperVoice)
 * and shows it as a subtitle. `canSpeak` says when it may talk at all (voice on, audio
 * unlocked, no menu or pause).
 */
export class KeeperSpeech {
  private director = new TauntDirector(0);
  /** Seconds left showing the current subtitle. */
  private subtitle = 0;
  /** The Keeper has seen the Wisp this level: the first sighting has its own line, said once. */
  private sighted = false;

  constructor(
    private readonly voice: KeeperVoice,
    private readonly el: HTMLElement,
    private readonly canSpeak: () => boolean,
  ) {}

  /** A new level: fresh lines (picked from its code), no sighting yet, silence. */
  reset(code: number): void {
    this.director = new TauntDirector(code);
    this.sighted = false;
    this.silence();
  }

  /** The Keeper reacts to a game moment at game time `time`: maybe speaks a line, always with a subtitle. */
  say(trigger: TauntTrigger, time: number): void {
    if (!this.canSpeak()) return;
    const line = this.director.pick(trigger, time);
    if (!line) return;
    // Don't talk over a line still being spoken (story beats interrupt).
    if (this.voice.speaking && !line.interrupt) return;
    this.voice.say(line.line, line.interrupt);
    this.el.textContent = `“${line.line.text}”`;
    this.el.style.opacity = '1';
    this.subtitle = subtitleTime(line.line.text);
  }

  /** A beam found the Wisp: the first time this level has its own line. */
  sighting(time: number): void {
    this.say(this.sighted ? 'spotted' : 'firstSight', time);
    this.sighted = true;
  }

  /** Stops speaking and hides the subtitle. */
  silence(): void {
    this.voice.stop();
    this.hide();
  }

  hide(): void {
    this.subtitle = 0;
    this.el.style.opacity = '0';
  }

  /** Every frame: the subtitle stays while its line is still being spoken. */
  update(dt: number): void {
    if (this.subtitle <= 0) return;
    this.subtitle -= dt;
    if (this.subtitle <= 0 && !this.voice.speaking) this.hide();
    else if (this.subtitle <= 0) this.subtitle = 0.2;
  }
}
