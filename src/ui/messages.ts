/** Seconds a message shows by default. */
const MESSAGE_SECONDS = 1.6;

export interface MessageOptions {
  /** Shown as an error (red). */
  error?: boolean;
  /** Seconds on screen (default MESSAGE_SECONDS). */
  seconds?: number;
  /** A hint: kept up over the messages that follow until its time is up. */
  hint?: boolean;
}

/** The short message line in the middle of the view: action results, warnings and hints. */
export class Messages {
  /** Seconds the current message has left. */
  private left = 0;
  /** Seconds the current hint has left; other messages wait until it's gone. */
  private hintLeft = 0;

  constructor(private readonly el: HTMLElement) {}

  show(text: string, { error = false, seconds = MESSAGE_SECONDS, hint = false }: MessageOptions = {}): void {
    if (!hint && this.hintLeft > 0) return;
    if (hint) this.hintLeft = seconds;
    this.el.textContent = text;
    this.el.className = error ? 'error' : '';
    this.el.style.opacity = '1';
    this.left = seconds;
  }

  /** Drops any hint, so the next message shows at once (a new level). */
  clearHint(): void {
    this.hintLeft = 0;
  }

  /** Every frame: fades the message out when its time is up. */
  update(dt: number): void {
    this.hintLeft = Math.max(0, this.hintLeft - dt);
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) this.el.style.opacity = '0';
  }
}
