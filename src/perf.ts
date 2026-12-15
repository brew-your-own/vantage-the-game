/**
 * A light timing probe for dev builds: named sections of a frame (simulation, refresh, HUD,
 * render…) and counters (objects created…), read with __vantage.bench() or
 * __vantage.perf.report(). Off by default, and then it costs a branch per call.
 */
interface Section {
  ms: number;
  calls: number;
  max: number;
}

export interface PerfReport {
  frames: number;
  /** Per section: mean milliseconds per frame, per call, the slowest call, and calls. */
  sections: Record<string, { perFrame: number; perCall: number; max: number; calls: number }>;
  counters: Record<string, number>;
}

export class Perf {
  enabled = false;
  private frames = 0;
  private readonly sections = new Map<string, Section>();
  private readonly counters = new Map<string, number>();

  /** Runs `fn`, adding its time to section `name` while enabled. */
  time<T>(name: string, fn: () => T): T {
    if (!this.enabled) return fn();
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      const ms = performance.now() - t0;
      const s = this.sections.get(name) ?? { ms: 0, calls: 0, max: 0 };
      s.ms += ms;
      s.calls++;
      s.max = Math.max(s.max, ms);
      this.sections.set(name, s);
    }
  }

  count(name: string, n = 1): void {
    if (this.enabled) this.counters.set(name, (this.counters.get(name) ?? 0) + n);
  }

  frame(): void {
    if (this.enabled) this.frames++;
  }

  reset(): void {
    this.frames = 0;
    this.sections.clear();
    this.counters.clear();
  }

  report(): PerfReport {
    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    const sections: PerfReport['sections'] = {};
    for (const [name, s] of this.sections) {
      sections[name] = { perFrame: r3(s.ms / Math.max(1, this.frames)), perCall: r3(s.ms / s.calls), max: r3(s.max), calls: s.calls };
    }
    return { frames: this.frames, sections, counters: Object.fromEntries(this.counters) };
  }
}

/** The game's probe (enabled only by the dev bench). */
export const perf = new Perf();
