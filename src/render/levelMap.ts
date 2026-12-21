import { HEX_SIZE } from '../core/constants';
import { SQRT3, cornerOffset, hexToWorld } from '../core/hex';
import type { World } from '../core/world';
import type { LevelPalette } from './palettes';
import { context2d } from '../ui/dom';

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Mixes two 0xRRGGBB colours: t = 0 gives a, 1 gives b. */
function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => {
    const x = (a >> s) & 255;
    const y = (b >> s) & 255;
    return Math.round(x + (y - x) * t) << s;
  };
  return ch(16) | ch(8) | ch(0);
}

export interface MapOptions {
  /** Tiles the Keeper would see a Wisp on (keeperSightTiles), tinted red. */
  sight?: Uint8Array;
}

/**
 * Draws a level from above on a 2D canvas: tiles shaded by height in the level's palette,
 * moss, the Keeper (red ring), its Relays (gold) and the Wisp's starting Husk (white).
 */
export function drawLevelMap(canvas: HTMLCanvasElement, world: World, palette: LevelPalette, opts: MapOptions = {}): void {
  const g = context2d(canvas);
  const { grid, heights, params } = world.terrain;
  const w = canvas.width;
  const h = canvas.height;
  // The map is a hexagon of `radius` tiles: fit its width (flat sides left and right).
  const span = SQRT3 * HEX_SIZE * (2 * params.radius + 1);
  const scale = Math.min(w, h) / span;
  const size = HEX_SIZE * scale;
  const cx = w / 2;
  const cy = h / 2;
  const at = (cell: number) => {
    const { q, r } = grid.cells[cell];
    const p = hexToWorld(q, r, HEX_SIZE);
    return { x: cx + p.x * scale, y: cy + p.z * scale };
  };
  const corners = Array.from({ length: 6 }, (_, i) => cornerOffset(i, size * 1.04));
  const hex = (x: number, y: number, radius = 1) => {
    g.beginPath();
    corners.forEach((c, i) => (i ? g.lineTo(x + c.x * radius, y + c.z * radius) : g.moveTo(x + c.x * radius, y + c.z * radius)));
    g.closePath();
  };

  g.fillStyle = css(palette.sky);
  g.fillRect(0, 0, w, h);
  const maxH = params.maxHeight;
  for (let i = 0; i < grid.count; i++) {
    const { x, y } = at(i);
    // Relay pinnacles may rise past the generator's highest level.
    const t = Math.min(1, heights[i] / maxH);
    // Low land dark (skirt), high land bright (the palette's top colour, then towards white).
    const base = t < 0.6 ? mix(palette.skirt, palette.tops[1], t / 0.6) : mix(palette.tops[1], 0xf4f0e0, ((t - 0.6) / 0.4) * 0.55);
    hex(x, y);
    g.fillStyle = css(opts.sight?.[i] ? mix(base, 0xff3020, 0.45) : base);
    g.fill();
    if (world.stacks[i].some((e) => e.kind === 'moss')) {
      g.fillStyle = '#9ce870';
      g.beginPath();
      g.arc(x, y, Math.max(0.8, size * 0.24), 0, Math.PI * 2);
      g.fill();
    }
  }

  // Markers stay readable on small maps: sized from the canvas as well as the tiles.
  const px = w / 132;
  const dot = (cell: number, fill: string, r: number) => {
    const { x, y } = at(cell);
    g.beginPath();
    g.arc(x, y, Math.max(r * px, size * r * 0.45), 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = Math.max(1.2 * px, size * 0.3);
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.stroke();
  };
  for (const relay of world.relays) dot(relay.cell, '#ffd36a', 3.2);
  dot(world.keeper.cell, '#ff5040', 4.2);
  dot(world.player.cell, '#ffffff', 3);
}
