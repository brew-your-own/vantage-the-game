/**
 * The resolution the game draws at, as a share of the screen's pixels across (1: every pixel).
 * GPU time follows the pixel count, so drawing at 0.7 roughly halves it, at the cost of a
 * softer picture. The player picks a fixed share, or `auto`: it drops while frames run slow
 * and climbs back when there is room.
 */
export type Resolution = 'auto' | 'full' | 'high' | 'low';

/** The menu's order: auto first, then fixed shares from sharpest to fastest. */
export const RESOLUTIONS: readonly Resolution[] = ['auto', 'full', 'high', 'low'];

/** The share of each fixed choice. */
const FIXED_SCALE: Readonly<Record<Exclude<Resolution, 'auto'>, number>> = { full: 1, high: 0.75, low: 0.5 };

/** What the menu's button says: the choice, and for auto the share it draws at now. */
export function resolutionLabel(choice: Resolution, scale: number): string {
  const percent = (x: number) => `${Math.round(x * 100)}%`;
  return choice === 'auto' ? `auto (${percent(scale)})` : percent(FIXED_SCALE[choice]);
}

/** The share to draw at for a fixed choice; for auto, `autoScale` (what it has settled on). */
export const resolutionScale = (choice: Resolution, autoScale: number) => (choice === 'auto' ? autoScale : FIXED_SCALE[choice]);

/** The steps `auto` moves through, sharpest first. */
export const AUTO_STEPS: readonly number[] = [1, 0.85, 0.7, 0.6, 0.5];

/** How `auto` decides. Times in seconds. */
export const AUTO = {
  /** Frames are judged a window at a time: about half a second. */
  window: 0.5,
  /** Slow: the window's average frame is longer than this (under ~54 fps). */
  slow: 1 / 54,
  /** Room to spare: every window this long ran at or above ~58 fps... */
  fast: 1 / 58,
  /** ...for this long, before trying a step sharper. */
  calm: 4,
  /** A step sharper that ran slow within this long was too far: it is not tried again for a while. */
  probe: 2,
  /** That while, doubling each time the same step fails, up to `maxBackoff`. */
  backoff: 10,
  maxBackoff: 120,
  /** Frames longer than this are hitches (a level loading, the tab coming back): ignored. */
  hitch: 0.25,
  /**
   * After a change, frames are not judged for this long: the change itself rebuilds the
   * drawing buffers, and that frame's length says nothing about the new step.
   */
  settle: 0.25,
  /**
   * A step down must make frames at least this much shorter (as a share) to have helped.
   * One that doesn't shows something else holds the frame rate: the browser capping it (30
   * fps on battery savers), the screen's refresh (48 or 50 Hz), or the CPU. Fewer pixels
   * can't help then, so it steps back up and takes that frame length as the cap.
   */
  helped: 0.9,
  /** Frames within this share of the cap are on time; clearly shorter ones mean the cap has lifted. */
  capMargin: 0.1,
};

/**
 * Picks the resolution step by step from how long frames take. Fed every frame's length
 * (`frame`), it returns the share to draw at; the caller applies it when it changes. Frames
 * are judged against 60 fps, or against the frame rate the browser allows when a step down
 * shows it is capped lower (AUTO.helped).
 */
export class AutoResolution {
  /** Index in AUTO_STEPS. */
  private step = 0;
  private windowTime = 0;
  private windowFrames = 0;
  /** Seconds in a row the windows have had room to spare. */
  private calmFor = 0;
  /** Seconds since the last step sharper (Infinity: none being tried). */
  private sinceProbe = Infinity;
  /** The sharpest step allowed for now, and until when (seconds of play), after a failed try. */
  private ceiling = 0;
  private ceilingUntil = 0;
  private backoff = AUTO.backoff;
  private clock = 0;
  /** Seconds left before frames are judged again, after a change. */
  private settling = 0;
  /** The frame length something other than the GPU holds frames to (AUTO.helped), or null. */
  private cap: number | null = null;
  /** After a step down: the average frame length before it, to see if it helped. */
  private droppedFrom: number | null = null;

  get scale(): number {
    return AUTO_STEPS[this.step];
  }

  /** Starts over at full resolution (no history), as when the setting is chosen again. */
  reset(): void {
    this.step = 0;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.calmFor = 0;
    this.sinceProbe = Infinity;
    this.ceiling = 0;
    this.ceilingUntil = 0;
    this.backoff = AUTO.backoff;
    this.clock = 0;
    this.settling = 0;
    this.cap = null;
    this.droppedFrom = null;
  }

  /** One frame of `dt` seconds was drawn: the share to draw at from now on. */
  frame(dt: number): number {
    if (!(dt > 0) || dt > AUTO.hitch) return this.scale;
    this.clock += dt;
    this.sinceProbe += dt;
    if (this.settling > 0) {
      this.settling -= dt;
      return this.scale;
    }
    this.windowTime += dt;
    this.windowFrames++;
    if (this.windowTime < AUTO.window) return this.scale;
    const average = this.windowTime / this.windowFrames;
    const length = this.windowTime;
    this.windowTime = 0;
    this.windowFrames = 0;
    const before = this.step;
    this.judge(average, length);
    if (this.step !== before) this.settling = AUTO.settle;
    return this.scale;
  }

  private judge(average: number, length: number): void {
    if (this.clock >= this.ceilingUntil) this.ceiling = 0;
    // Frames clearly shorter than the cap: it has lifted (a battery saver turned off).
    if (this.cap !== null && average < this.cap * (1 - AUTO.capMargin)) this.cap = null;
    const before = this.droppedFrom;
    this.droppedFrom = null;
    if (before !== null && average > before * AUTO.helped) {
      // Fewer pixels, frames no shorter: the GPU isn't what holds them. Back up, and take this
      // frame length as the cap.
      this.cap = before;
      this.step--;
      this.calmFor = 0;
      return;
    }
    const cap = (this.cap ?? 0) * (1 + AUTO.capMargin);
    if (average > Math.max(AUTO.slow, cap)) {
      this.calmFor = 0;
      // A step sharper just tried, and too much: back down, and leave it for a while.
      if (this.sinceProbe < AUTO.probe) {
        this.ceiling = this.step + 1;
        this.ceilingUntil = this.clock + this.backoff;
        this.backoff = Math.min(AUTO.maxBackoff, this.backoff * 2);
      } else if (this.step < AUTO_STEPS.length - 1) {
        // A step down from where frames had settled: the next window tells if it helped.
        this.droppedFrom = average;
      }
      this.sinceProbe = Infinity;
      this.step = Math.min(AUTO_STEPS.length - 1, this.step + 1);
      return;
    }
    this.calmFor = average <= Math.max(AUTO.fast, cap) ? this.calmFor + length : 0;
    // A step sharper that held: the next failure starts the wait afresh.
    if (this.sinceProbe >= AUTO.probe && this.sinceProbe !== Infinity) {
      this.sinceProbe = Infinity;
      this.backoff = AUTO.backoff;
    }
    if (this.calmFor >= AUTO.calm && this.step > this.ceiling) {
      this.step--;
      this.calmFor = 0;
      this.sinceProbe = 0;
    }
  }
}
