/**
 * The Keeper's voice. A line with a recording (voice/<id>.mp3, bundled at build time) plays
 * that file; any other line falls back to the browser's speech synthesis, restricted to
 * voices that run on this machine (`localService`), so no text ever leaves it. With neither,
 * the Keeper stays silent and only the subtitles show.
 *
 * Neither path goes through WebAudio, so mute, pause and volume are applied here.
 */
import type { Line } from './taunts';

/** Preferred local voices, best first (deep, steady voices suit the Keeper). */
const PREFERRED = ['Daniel', 'Fred', 'Ralph', 'Alex', 'Albert', 'Microsoft David', 'Microsoft Mark', 'Microsoft George'];

const VOLUME = 0.9;

/** Recorded lines by id: the files in voice/ at build time (in dev, as they are dropped in). */
const RECORDINGS: ReadonlyMap<string, string> = new Map(
  Object.entries(import.meta.glob<string>('/voice/*.mp3', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.mp3'.length),
    url,
  ]),
);

/** Whether a line has a recording. */
export const hasRecording = (id: string): boolean => RECORDINGS.has(id);

/** Whether any line is recorded: the ElevenLabs credit shows only then. */
export const anyRecording = RECORDINGS.size > 0;

/**
 * Credit for the recordings. ElevenLabs' free plan requires "elevenlabs.io" (or "11.ai")
 * wherever its audio is published; see voice/README.md.
 */
export const VOICE_CREDIT = 'Keeper voice: elevenlabs.io';

export class KeeperVoice {
  /** Player setting: the Keeper speaks at all. */
  enabled = true;
  /** Master mute (U). */
  muted = false;
  private voice: SpeechSynthesisVoice | null = null;
  private synth: SpeechSynthesis | null = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  /** The recording playing, if any. */
  private audio: HTMLAudioElement | null = null;

  constructor() {
    const synth = this.synth;
    if (!synth) return;
    this.chooseVoice(synth);
    // Voices often load after the page does.
    synth.addEventListener('voiceschanged', () => this.chooseVoice(synth));
  }

  /** Name of the synthetic voice in use, or null when no local voice is available. */
  get voiceName(): string | null {
    return this.voice?.name ?? null;
  }

  get speaking(): boolean {
    return (!!this.audio && !this.audio.paused && !this.audio.ended) || !!this.synth?.speaking;
  }

  private chooseVoice(synth: SpeechSynthesis): void {
    const local = synth.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith('en'));
    const named = (n: string) => local.find((v) => v.name === n || v.name.startsWith(`${n} `));
    this.voice = PREFERRED.map(named).find((v) => v) ?? local.find((v) => v.default) ?? local[0] ?? null;
  }

  /** Speaks a line. Unless `interrupt`, a line already being spoken is left to finish. */
  say(line: Line, interrupt = false): boolean {
    if (!this.enabled || this.muted) return false;
    if (this.speaking) {
      if (!interrupt) return false;
      this.stop();
    }
    return this.play(line);
  }

  /** Plays a line now, whatever the voice setting: for auditioning lines in the menu. */
  preview(line: Line): boolean {
    this.stop();
    return this.play(line);
  }

  private play(line: Line): boolean {
    const url = RECORDINGS.get(line.id);
    if (url) {
      const audio = new Audio(url);
      audio.volume = VOLUME;
      // A failed play (autoplay rules, a bad file) just leaves the subtitle.
      audio.play().catch(() => {});
      this.audio = audio;
      return true;
    }
    if (!this.synth || !this.voice) return false;
    const u = new SpeechSynthesisUtterance(line.text);
    u.voice = this.voice;
    u.lang = this.voice.lang;
    u.pitch = 0.4;
    u.rate = 0.82;
    u.volume = VOLUME;
    this.synth.speak(u);
    return true;
  }

  stop(): void {
    this.audio?.pause();
    this.audio = null;
    this.synth?.cancel();
  }
}
