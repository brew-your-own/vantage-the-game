import type * as THREE from 'three';

/** GPU time of drawn frames, from WebGL timer queries (dev builds only). */
export interface GpuTiming {
  /** Median, 10th and 90th percentile GPU time of a frame, in ms. */
  median: number;
  p10: number;
  p90: number;
  /** Frames measured (frames the GPU reported as disjoint are dropped). */
  frames: number;
  /** The canvas's drawing buffer, in pixels. */
  width: number;
  height: number;
  antialias: boolean;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Times `frames` calls of `draw` on the GPU, one per animation frame as the game draws them,
 * each inside a timer query; the answers are collected as the GPU gives them. Stop the live
 * loop first, so only the measured frames draw. Needs EXT_disjoint_timer_query_webgl2 (Chrome
 * on desktop has it; Safari doesn't).
 */
export async function gpuTime(renderer: THREE.WebGLRenderer, draw: () => void, frames = 120): Promise<GpuTiming | string> {
  const gl = renderer.getContext();
  if (!(gl instanceof WebGL2RenderingContext)) return 'needs WebGL2';
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return 'no EXT_disjoint_timer_query_webgl2 in this browser';
  const pending: WebGLQuery[] = [];
  const times: number[] = [];
  const collect = () => {
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = pending.shift() as WebGLQuery;
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) times.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
  };
  for (let i = 0; i < frames; i++) {
    await nextFrame();
    const query = gl.createQuery();
    if (!query) return 'could not create a query';
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    draw();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pending.push(query);
    collect();
  }
  while (pending.length) {
    await nextFrame();
    collect();
  }
  if (!times.length) return 'every frame was disjoint: try again';
  times.sort((a, b) => a - b);
  const at = (q: number) => Math.round(times[Math.min(times.length - 1, Math.floor(q * times.length))] * 100) / 100;
  return {
    median: at(0.5),
    p10: at(0.1),
    p90: at(0.9),
    frames: times.length,
    width: gl.drawingBufferWidth,
    height: gl.drawingBufferHeight,
    antialias: gl.getContextAttributes()?.antialias ?? false,
  };
}
