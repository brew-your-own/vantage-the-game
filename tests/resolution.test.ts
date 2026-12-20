import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTO, AUTO_STEPS, AutoResolution, resolutionLabel, resolutionScale } from '../src/render/resolution';
import { loadSettings } from '../src/storage/settings';

const VSYNC = 1 / 60;

/**
 * Plays `seconds` on a machine whose GPU needs `fullFrame` seconds for a frame at full
 * resolution, and less in proportion to the pixels (the scale squared); frames never come
 * faster than the screen's 60 Hz, or than `minFrame` (a capped frame rate). Returns the
 * scale of every frame.
 */
function play(auto: AutoResolution, seconds: number, fullFrame: number, switchCost = 0, minFrame = VSYNC): number[] {
  const scales: number[] = [];
  let last = auto.scale;
  for (let t = 0; t < seconds; ) {
    // A change of resolution rebuilds the drawing buffers: that frame takes longer.
    const dt = Math.max(VSYNC, minFrame, fullFrame * auto.scale ** 2) + (auto.scale !== last ? switchCost : 0);
    last = auto.scale;
    scales.push(auto.frame(dt));
    t += dt;
  }
  return scales;
}

describe('auto resolution', () => {
  it('stays at full resolution while frames keep up', () => {
    const auto = new AutoResolution();
    expect(new Set(play(auto, 30, 0.012))).toEqual(new Set([1]));
  });

  it('steps down while frames run slow, as far as the lowest step', () => {
    const auto = new AutoResolution();
    // So slow that even the lowest step can't keep up.
    play(auto, 5, 0.2);
    expect(auto.scale).toBe(AUTO_STEPS[AUTO_STEPS.length - 1]);
  });

  it('settles on the sharpest step that keeps up, within a few seconds', () => {
    const auto = new AutoResolution();
    // Full resolution takes 28 ms (36 fps); 0.85 takes 20 ms, still too slow; 0.7 takes 14 ms.
    const scales = play(auto, 3, 0.028);
    expect(scales.at(-1)).toBe(0.7);
  });

  it('climbs back when there is room again', () => {
    const auto = new AutoResolution();
    play(auto, 3, 0.028);
    expect(auto.scale).toBe(0.7);
    // The heavy scene is gone: a step sharper every few seconds.
    play(auto, AUTO.calm + 1, 0.01);
    expect(auto.scale).toBe(0.85);
    play(auto, AUTO.calm + 1, 0.01);
    expect(auto.scale).toBe(1);
  });

  it('does not keep flipping to a step that is too slow: it waits longer each time', () => {
    const auto = new AutoResolution();
    // Full resolution takes 22 ms (too slow); 0.85 takes 16 ms (keeps up).
    const scales = play(auto, 120, 0.022);
    const tries = scales.filter((s, i) => s === 1 && scales[i - 1] === 0.85).length;
    // Tries after 10 s, then 20, 40, 80: 4 at most in two minutes.
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThanOrEqual(4);
    // Nearly all the time at the step that keeps up.
    expect(scales.filter((s) => s === 0.85).length / scales.length).toBeGreaterThan(0.95);
    expect(auto.scale).toBe(0.85);
  });

  it('a change’s own slow frame is not taken for the new step running slow', () => {
    const auto = new AutoResolution();
    play(auto, 3, 0.028, 0.08);
    expect(auto.scale).toBe(0.7);
    // Room again: it climbs back to full resolution, each switch costing an 80 ms frame.
    const scales = play(auto, 2 * (AUTO.calm + 1), 0.01, 0.08);
    expect(auto.scale).toBe(1);
    // Straight up, without falling back on the way.
    expect(scales.filter((s, i) => i > 0 && s < scales[i - 1])).toEqual([]);
  });

  it('ignores hitches: a level loading, the tab coming back', () => {
    const auto = new AutoResolution();
    for (let i = 0; i < 20; i++) auto.frame(VSYNC);
    auto.frame(1.5);
    auto.frame(0);
    auto.frame(Number.NaN);
    for (let i = 0; i < 40; i++) auto.frame(VSYNC);
    expect(auto.scale).toBe(1);
  });

  it('stays sharp when the frame rate is capped, not the GPU: 30 fps savers, 48 and 50 Hz screens', () => {
    for (const hz of [30, 48, 50]) {
      const auto = new AutoResolution();
      const scales = play(auto, 60, 0.008, 0, 1 / hz);
      expect(auto.scale).toBe(1);
      // One step down to find out, and straight back.
      expect(scales.filter((s) => s === 1).length / scales.length).toBeGreaterThan(0.95);
    }
  });

  it('under a capped frame rate, still steps down while the GPU is what is slow', () => {
    const auto = new AutoResolution();
    // 30 fps cap; full resolution takes 45 ms, 0.85 takes 32 ms (on time), 0.7 no shorter.
    play(auto, 30, 0.045, 0, 1 / 30);
    expect(auto.scale).toBe(0.85);
  });

  it('judges by 60 fps again once the cap lifts', () => {
    const auto = new AutoResolution();
    play(auto, 10, 0.028, 0, 1 / 30);
    expect(auto.scale).toBe(1);
    // The battery saver is off: 28 ms frames are the GPU's, too slow for 60 fps.
    play(auto, 5, 0.028);
    expect(auto.scale).toBe(0.7);
  });

  it('starts over at full resolution', () => {
    const auto = new AutoResolution();
    play(auto, 5, 0.2);
    auto.reset();
    expect(auto.scale).toBe(1);
  });
});

describe('the resolution setting', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stored = (value: unknown) => {
    const store = JSON.stringify({ resolution: value });
    vi.stubGlobal('window', { localStorage: { getItem: () => store }, matchMedia: () => ({ matches: false }) });
    return loadSettings().resolution;
  };

  it('is auto unless a known choice was saved', () => {
    expect(stored(undefined)).toBe('auto');
    expect(stored('ultra')).toBe('auto');
    expect(stored(0.5)).toBe('auto');
    expect(stored('low')).toBe('low');
    expect(stored('full')).toBe('full');
  });

  it('the share each choice draws at, and what the menu says', () => {
    expect(resolutionScale('full', 0.6)).toBe(1);
    expect(resolutionScale('high', 0.6)).toBe(0.75);
    expect(resolutionScale('low', 0.6)).toBe(0.5);
    expect(resolutionScale('auto', 0.6)).toBe(0.6);
    expect(resolutionLabel('auto', 0.85)).toBe('auto (85%)');
    expect(resolutionLabel('high', 1)).toBe('75%');
  });
});
