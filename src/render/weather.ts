import * as THREE from 'three';
import { HEX_SIZE, LEVEL_HEIGHT } from '../core/constants';
import { hexToWorld } from '../core/hex';
import { Rng } from '../core/rng';
import type { Terrain } from '../core/terrain';
import type { WeatherKind } from './palettes';
import { BASE_Y } from './terrainMesh';
import { context2d } from '../ui/dom';

/** How a kind of weather looks: how many particles, drawn as dots or streaks, and in what colour. */
interface Look {
  count: number;
  draw: 'dot' | 'streak';
  color: number;
  /** Dot size in world units. */
  size?: number;
  /** Streak length, in seconds of travel. */
  tail?: number;
  /** Additive glows (embers, fireflies) ignore the haze; dull things (snow, rain, sand) fade into it. */
  glow: boolean;
  opacity: number;
}

const WEATHER: Record<WeatherKind, Look> = {
  snow: { count: 1400, draw: 'dot', color: 0xeef6ff, size: 0.09, glow: false, opacity: 0.9 },
  rain: { count: 700, draw: 'streak', color: 0xa8b4c8, tail: 0.035, glow: false, opacity: 0.38 },
  embers: { count: 220, draw: 'dot', color: 0xff8a3a, size: 0.1, glow: true, opacity: 1 },
  spores: { count: 340, draw: 'dot', color: 0xd8f07a, size: 0.07, glow: true, opacity: 0.85 },
  fireflies: { count: 140, draw: 'dot', color: 0xfff27a, size: 0.14, glow: true, opacity: 1 },
  sand: { count: 450, draw: 'streak', color: 0xe0bc84, tail: 0.07, glow: false, opacity: 0.4 },
  plankton: { count: 300, draw: 'dot', color: 0x7af0e0, size: 0.055, glow: true, opacity: 0.8 },
  glimmer: { count: 320, draw: 'dot', color: 0xd0a8ff, size: 0.07, glow: true, opacity: 0.9 },
};

/** The most particles any kind uses (buffers are sized once for it). */
const MAX = Math.max(...Object.values(WEATHER).map((l) => l.count));
/** Snow and rain fall in a box that follows the camera: half its width, and its height above and below. */
const BOX = { half: 14, above: 8, below: 6 };
/** Things that rise from the land (embers, spores...) start on tiles this close to the camera. */
const NEAR = 13;
/** The way the wind blows (sand, rain): a fixed direction across every island. */
const WIND = new THREE.Vector2(0.8, 0.6).normalize();

const DOT_TEXTURE = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = context2d(c);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();

/** Rises in over the first 15% of a life and fades out over the last 25%. */
const envelope = (e: number) => THREE.MathUtils.smoothstep(e, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(e, 0.75, 1));

/**
 * Weather over the island, one kind per palette: snow on tundra, embers on ember, spores on
 * lichen, fireflies on meadow, blowing sand on dune, rising plankton on reef, falling
 * glimmer on violet, rain on slate. Purely a picture: it changes nothing in the game.
 */
export class Weather {
  readonly group = new THREE.Group();
  private kind: WeatherKind | null = null;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly phase = new Float32Array(MAX);
  private readonly dots: THREE.Points;
  private readonly streaks: THREE.LineSegments;
  private readonly dotPos = new Float32Array(MAX * 3);
  private readonly dotCol = new Float32Array(MAX * 4);
  private readonly linePos = new Float32Array(MAX * 6);
  private readonly lineCol = new Float32Array(MAX * 8);
  /** Tops of the land's tiles (x, y, z), where things rise from or settle near. */
  private tops: number[] = [];
  /** Where the camera is, and where it was when the weather was last filled in round it. */
  private readonly eye = new THREE.Vector3();
  private readonly filledAt = new THREE.Vector3(1e9, 0, 0);
  private readonly rng = new Rng(0x3a7e);
  private readonly color = new THREE.Color();

  constructor() {
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dotPos, 3));
    dg.setAttribute('color', new THREE.BufferAttribute(this.dotCol, 4));
    this.dots = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ map: DOT_TEXTURE, vertexColors: true, transparent: true, depthWrite: false }),
    );
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(this.lineCol, 4));
    this.streaks = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    for (const o of [this.dots, this.streaks]) {
      o.frustumCulled = false;
      o.visible = false;
      this.group.add(o);
    }
  }

  /** The palette's weather (none hides it). */
  setKind(kind: WeatherKind | undefined): void {
    this.kind = kind ?? null;
    if (!this.kind) {
      this.dots.visible = this.streaks.visible = false;
      return;
    }
    const look = WEATHER[this.kind];
    const blending = look.glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    const dm = this.dots.material as THREE.PointsMaterial;
    dm.size = look.size ?? 0.06;
    for (const m of [dm, this.streaks.material as THREE.LineBasicMaterial]) {
      m.blending = blending;
      m.fog = !look.glow;
      m.needsUpdate = true;
    }
    this.color.setHex(look.color);
    this.dots.geometry.setDrawRange(0, look.draw === 'dot' ? look.count : 0);
    this.streaks.geometry.setDrawRange(0, look.draw === 'streak' ? look.count * 2 : 0);
    this.refill();
  }

  /** The land, for things that rise from it (call when the land changes). */
  setTerrain(terrain: Terrain): void {
    const { grid, heights } = terrain;
    this.tops = [];
    for (let i = 0; i < grid.count; i++) {
      const c = hexToWorld(grid.cells[i].q, grid.cells[i].r, HEX_SIZE);
      this.tops.push(c.x, heights[i] * LEVEL_HEIGHT, c.z);
    }
    this.refill();
  }

  /** Scatters every particle through its life, so weather is already there when a level opens. */
  private refill(): void {
    if (!this.kind || !this.tops.length) return;
    this.filledAt.copy(this.eye);
    for (let i = 0; i < WEATHER[this.kind].count; i++) this.spawn(i, true);
  }

  /** A random tile top near the camera (any tile if none is near), nudged off its centre. */
  private ground(i: number, lift: number): void {
    const r = this.rng;
    const n = this.tops.length / 3;
    let k = Math.floor(r.next() * n) * 3;
    for (let tries = 0; tries < 12; tries++) {
      const dx = this.tops[k] - this.eye.x,
        dz = this.tops[k + 2] - this.eye.z;
      if (dx * dx + dz * dz < NEAR * NEAR) break;
      k = Math.floor(r.next() * n) * 3;
    }
    this.pos[i * 3] = this.tops[k] + r.range(-0.8, 0.8);
    this.pos[i * 3 + 1] = this.tops[k + 1] + lift;
    this.pos[i * 3 + 2] = this.tops[k + 2] + r.range(-0.8, 0.8);
  }

  /** A random point in the camera's box: at its top, or anywhere in it if `fill`. */
  private sky(i: number, fill: boolean): void {
    const r = this.rng;
    const top = this.eye.y + BOX.above;
    this.pos[i * 3] = this.eye.x + r.range(-BOX.half, BOX.half);
    this.pos[i * 3 + 1] = fill ? r.range(this.eye.y - BOX.below, top) : top + r.range(0, 1);
    this.pos[i * 3 + 2] = this.eye.z + r.range(-BOX.half, BOX.half);
  }

  private setVel(i: number, x: number, y: number, z: number): void {
    this.vel[i * 3] = x;
    this.vel[i * 3 + 1] = y;
    this.vel[i * 3 + 2] = z;
  }

  private spawn(i: number, fill: boolean): void {
    const r = this.rng;
    this.phase[i] = r.range(0, Math.PI * 2);
    this.age[i] = 0;
    this.life[i] = Infinity;
    switch (this.kind) {
      case 'snow':
        this.sky(i, fill);
        this.setVel(i, WIND.x * 0.15, -r.range(0.45, 0.85), WIND.y * 0.15);
        break;
      case 'rain':
        this.sky(i, fill);
        this.setVel(i, WIND.x * 1.4, -r.range(9, 12), WIND.y * 1.4);
        break;
      case 'embers':
        this.ground(i, 0.05);
        this.setVel(i, 0, r.range(0.35, 0.8), 0);
        this.life[i] = r.range(3, 6);
        break;
      case 'spores': {
        this.ground(i, r.range(0.3, 2.5));
        const a = r.range(0, Math.PI * 2),
          s = r.range(0.04, 0.12);
        this.setVel(i, Math.cos(a) * s, r.range(-0.02, 0.04), Math.sin(a) * s);
        this.life[i] = r.range(6, 10);
        break;
      }
      case 'fireflies':
        this.ground(i, r.range(0.2, 1.4));
        this.setVel(i, 0, 0, 0);
        this.life[i] = r.range(8, 14);
        break;
      case 'sand': {
        this.ground(i, r.range(0.05, 1));
        const s = r.range(2.5, 4.5);
        this.setVel(i, WIND.x * s, r.range(-0.1, 0.25), WIND.y * s);
        this.life[i] = r.range(0.8, 1.8);
        break;
      }
      case 'plankton':
        this.ground(i, r.range(0, 1));
        this.setVel(i, 0, r.range(0.12, 0.3), 0);
        this.life[i] = r.range(7, 11);
        break;
      case 'glimmer':
        this.ground(i, r.range(1, 5));
        this.setVel(i, 0, -r.range(0.15, 0.35), 0);
        this.life[i] = r.range(6, 10);
        break;
    }
    // Starts somewhere through its life, so a level opens mid-weather.
    if (fill && Number.isFinite(this.life[i])) this.age[i] = r.range(0, this.life[i]);
  }

  /** Call every frame with the camera's position; `moving` false hides it (reduced motion). */
  update(dt: number, time: number, moving: boolean, eye: THREE.Vector3): void {
    const kind = this.kind;
    const show = moving && kind !== null && this.tops.length > 0;
    this.dots.visible = this.streaks.visible = show;
    if (!show) return;
    this.eye.copy(eye);
    // A new level or a switch of view moves the camera far: fill the weather in round it again.
    if (this.eye.distanceTo(this.filledAt) > NEAR) this.refill();
    const look = WEATHER[kind];
    const { pos, vel, age, life, phase } = this;
    const floor = BASE_Y;
    for (let i = 0; i < look.count; i++) {
      age[i] += dt;
      if (age[i] > life[i]) this.spawn(i, false);
      const p = phase[i];
      let sx = 0,
        sz = 0,
        bright = 1;
      switch (kind) {
        case 'snow':
          sx = Math.sin(time * 1.1 + p) * 0.25;
          sz = Math.cos(time * 0.9 + p) * 0.2;
          bright = Math.min(1, age[i]);
          break;
        case 'rain':
          bright = Math.min(1, age[i] * 4);
          break;
        case 'embers':
          sx = Math.sin(time * 2.1 + p) * 0.18;
          sz = Math.cos(time * 1.7 + p) * 0.18;
          bright = envelope(age[i] / life[i]) * (0.65 + 0.35 * Math.sin(time * 13 + p * 3));
          break;
        case 'spores':
          vel[i * 3 + 1] += Math.sin(time * 0.7 + p) * 0.02 * dt;
          bright = envelope(age[i] / life[i]);
          break;
        case 'fireflies': {
          const heading = p + time * 0.4 + Math.sin(time * 0.9 + p * 2) * 1.5;
          sx = Math.cos(heading) * 0.35;
          sz = Math.sin(heading) * 0.35;
          vel[i * 3 + 1] = Math.sin(time * 0.8 + p) * 0.12;
          bright = envelope(age[i] / life[i]) * Math.max(0, Math.sin(time * (1.4 + (p % 1)) + p)) ** 3;
          break;
        }
        case 'sand':
        case 'glimmer':
          bright = envelope(age[i] / life[i]);
          if (kind === 'glimmer') bright *= 0.55 + 0.45 * Math.max(0, Math.sin(time * 3 + p)) ** 4;
          break;
        case 'plankton':
          sx = Math.sin(time * 0.8 + p) * 0.08;
          sz = Math.cos(time * 0.7 + p) * 0.08;
          bright = envelope(age[i] / life[i]);
          break;
      }
      pos[i * 3] += (vel[i * 3] + sx) * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += (vel[i * 3 + 2] + sz) * dt;
      if (kind === 'snow' || kind === 'rain') {
        // Falls through the camera's box (and past the island into the clouds), then starts
        // again at its top; it wraps sideways to stay round the camera as it moves.
        if (pos[i * 3 + 1] < Math.max(floor, eye.y - BOX.below)) this.spawn(i, false);
        for (const a of [0, 2]) {
          const d = pos[i * 3 + a] - eye.getComponent(a);
          if (d > BOX.half) pos[i * 3 + a] -= 2 * BOX.half;
          else if (d < -BOX.half) pos[i * 3 + a] += 2 * BOX.half;
        }
      }
      const a = look.opacity * bright;
      // Additive glows fade by colour; the rest by alpha.
      const c = look.glow ? a : 1;
      if (look.draw === 'dot') {
        this.dotPos.set([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], i * 3);
        this.dotCol.set([this.color.r * c, this.color.g * c, this.color.b * c, a], i * 4);
      } else {
        const t = look.tail ?? 0.05;
        // biome-ignore format: the streak's two ends, one point (x, y, z) to a line
        this.linePos.set([
          pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2],
          pos[i * 3] - vel[i * 3] * t, pos[i * 3 + 1] - vel[i * 3 + 1] * t, pos[i * 3 + 2] - vel[i * 3 + 2] * t,
        ], i * 6);
        this.lineCol.set(
          [this.color.r * c, this.color.g * c, this.color.b * c, a, this.color.r * c, this.color.g * c, this.color.b * c, 0],
          i * 8,
        );
      }
    }
    const geo = look.draw === 'dot' ? this.dots.geometry : this.streaks.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }
}
