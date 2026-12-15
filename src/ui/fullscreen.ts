import { html, setHtml, trusted } from './html';

/** Corner arrows pointing out (enter fullscreen) or in (leave it). */
const ICON = {
  enter: trusted('<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>'),
  exit: trusted('<path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4"/>'),
};

/**
 * Fullscreen for the whole page, and the in-game button that toggles it. Browsers allow it
 * only from a click or a key, so it isn't kept between visits. `onChange` runs whenever the
 * page enters or leaves fullscreen (Esc and the browser can leave it too); `onFail` when the
 * browser refuses.
 */
export class Fullscreen {
  constructor(
    private readonly button: HTMLButtonElement,
    private readonly onChange: () => void,
    private readonly onFail: () => void,
  ) {
    document.body.classList.toggle('no-fullscreen', !document.fullscreenEnabled);
    button.addEventListener('click', () => {
      this.toggle();
      button.blur(); // keeps Space and Enter for the game
    });
    document.addEventListener('fullscreenchange', () => {
      this.render();
      this.onChange();
    });
    this.render();
  }

  get on(): boolean {
    return !!document.fullscreenElement;
  }

  toggle(): void {
    const done = this.on ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done.catch(() => this.onFail());
  }

  /** The button's icon and label follow the page's state. */
  private render(): void {
    const label = this.on ? 'leave fullscreen' : 'fullscreen';
    this.button.title = label;
    this.button.setAttribute('aria-label', label);
    setHtml(
      this.button,
      html`<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
        stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${this.on ? ICON.exit : ICON.enter}</svg>`,
    );
  }
}
