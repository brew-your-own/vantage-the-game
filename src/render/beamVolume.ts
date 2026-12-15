import * as THREE from 'three';
import { sampleSurface } from '../core/surface';
import type { Terrain } from '../core/terrain';

/** Full half-width of the drawn wedge; narrower beams scale the mesh along z. */
export const BEAM_HALF_ANGLE = (15 * Math.PI) / 180;
/** The wedge's top and bottom faces slope by these (rise per unit out from the lamp). */
const TOP_SLOPE = 0.05;
const BOTTOM_SLOPE = -0.2;
/** Resolution of the shadow map: angular slices across the beam, and steps along it. */
const SLICES = 32;
const STEPS = 64;
/** Shadow slopes are stored as bytes over this range. */
const SLOPE_RANGE = 1;
/**
 * The land around a lamp, cached: directions over a full turn, and distances along each
 * (twice as fine as the beam's steps, so no rise falls between two samples).
 */
const BINS = 2048;
const DEPTH = STEPS * 2;
const TURN = Math.PI * 2;

/** How a beam's shadow map is worked out: from the cache (the game), or sampled afresh each frame (the reference). */
export type HorizonMode = 'cached' | 'exact';

/**
 * A lamp's beam drawn as lit air: brightest along its middle and near the lamp, fading out
 * with distance and toward its sides, with dust drifting through it. Where the land rises
 * into the beam, the air beyond is in shadow.
 *
 * The shadow is a picture only: what counts in play is the lit tiles (core/keeper.ts), which
 * also take objects into account. Here only the land casts shadows, from a small map of the
 * highest slope the land reaches along each slice of the beam, redrawn as the beam turns.
 *
 * Sampling the land for that map every frame cost more than anything else in a frame. The
 * lamp stays put, so the land around it is sampled once per direction instead, the first
 * time the beam sweeps over it (`Horizon`), and each frame's map is read from that.
 */
export class BeamVolume {
  /** Dev: 'exact' samples the land every frame, as before the cache, to compare the two. */
  static mode: HorizonMode = 'cached';
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly horizon = new Uint8Array(SLICES * STEPS);
  private readonly texture: THREE.DataTexture;
  private readonly tmp = new THREE.Vector3();
  private readonly lamp = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private cache: Horizon | null = null;
  /** Each slice's direction (bin) and stretch last frame: unchanged, the map is too. */
  private readonly lastBin = new Int32Array(SLICES).fill(-1);
  private readonly lastK = new Float32Array(SLICES);
  private lastMode: HorizonMode | null = null;

  constructor(
    private readonly length: number,
    near: THREE.Color,
  ) {
    this.texture = new THREE.DataTexture(this.horizon, SLICES, STEPS, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.horizon.fill(0); // slope −1: nothing in shadow
    this.texture.needsUpdate = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uNear: { value: near.clone() },
        uLength: { value: length },
        uHalf: { value: BEAM_HALF_ANGLE },
        uOpacity: { value: 1 },
        uTime: { value: 0 },
        uHorizon: { value: this.texture },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(wedgeGeometry(length), this.material);
  }

  set opacity(v: number) {
    this.material.uniforms.uOpacity.value = v;
  }

  /**
   * Call every frame, after the mesh is placed and turned. `time` drives the dust (pass a
   * constant to hold it still); `terrain` null skips the shadows.
   */
  update(terrain: Terrain | null, time: number): void {
    this.material.uniforms.uTime.value = time;
    if (!terrain || !this.mesh.visible) return;
    const m = this.mesh;
    m.updateWorldMatrix(true, false);
    m.getWorldPosition(this.lamp);
    m.getWorldScale(this.scale);
    if (BeamVolume.mode === 'exact') this.sampleExact(terrain);
    else if (!this.sampleCached(terrain)) return;
    this.lastMode = BeamVolume.mode;
    this.texture.needsUpdate = true;
  }

  /** The shadow map, as last worked out (bytes: slices across, steps along). For tests. */
  get horizonMap(): Uint8Array {
    return this.horizon;
  }

  /** Reads the map from the land cached around the lamp. False when nothing changed since last frame. */
  private sampleCached(terrain: Terrain): boolean {
    const e = this.mesh.matrixWorld.elements;
    // Each slice's direction on the ground, and how far one unit along it reaches there (the
    // mesh is narrowed across the beam, so the slices off its middle are shortened).
    const bins = new Int32Array(SLICES);
    const ks = new Float32Array(SLICES);
    let kMax = 0;
    let same = this.lastMode === 'cached';
    for (let j = 0; j < SLICES; j++) {
      const a = (((j + 0.5) / SLICES) * 2 - 1) * BEAM_HALF_ANGLE;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const wx = e[0] * ca + e[8] * sa;
      const wz = e[2] * ca + e[10] * sa;
      const k = Math.hypot(wx, wz);
      const turn = Math.atan2(wz, wx) / TURN;
      bins[j] = Math.round((turn - Math.floor(turn)) * BINS) % BINS;
      ks[j] = k;
      kMax = Math.max(kMax, k);
      if (bins[j] !== this.lastBin[j] || Math.abs(k - this.lastK[j]) > 1e-6) same = false;
    }
    if (same) return false;
    this.lastBin.set(bins);
    this.lastK.set(ks);
    const reach = this.length * kMax;
    if (!this.cache?.fits(terrain, this.lamp, reach)) {
      this.cache = new Horizon(terrain, this.lamp.clone(), reach * 1.25);
    }
    const cache = this.cache;
    for (let j = 0; j < SLICES; j++) {
      const column = cache.column(bins[j]);
      const toLocal = ks[j] / this.scale.y;
      for (let i = 0; i < STEPS; i++) {
        // Everything the land does up to this step's distance on the ground.
        const d = ((i + 0.5) / STEPS) * this.length * ks[j];
        const n = Math.floor((d / cache.reach) * DEPTH - 0.5);
        const highest = n < 0 ? -SLOPE_RANGE : Math.max(-SLOPE_RANGE, column[Math.min(n, DEPTH - 1)] * toLocal);
        this.horizon[i * SLICES + j] = toByte(highest);
      }
    }
    return true;
  }

  /** Samples the land along each slice afresh (the reference the cache is checked against). */
  private sampleExact(terrain: Terrain): void {
    const m = this.mesh;
    this.lastBin.fill(-1);
    for (let j = 0; j < SLICES; j++) {
      const a = (((j + 0.5) / SLICES) * 2 - 1) * BEAM_HALF_ANGLE;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      let highest = -SLOPE_RANGE;
      for (let i = 0; i < STEPS; i++) {
        const r = ((i + 0.5) / STEPS) * this.length;
        const p = this.tmp.set(r * ca, 0, r * sa).applyMatrix4(m.matrixWorld);
        const s = sampleSurface(terrain, p.x, p.z);
        if (s) highest = Math.max(highest, (s.y - this.lamp.y) / this.scale.y / r);
        this.horizon[i * SLICES + j] = toByte(highest);
      }
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

const toByte = (slope: number) => Math.round(Math.min(1, Math.max(0, (slope + SLOPE_RANGE) / (2 * SLOPE_RANGE))) * 255);

/**
 * The land around a lamp: along each of BINS directions, the steepest rise from the lamp
 * reached so far at each distance (world units: height over distance, as a running
 * maximum). A direction is sampled the first time a beam sweeps over it.
 */
class Horizon {
  private readonly columns: (Float32Array | undefined)[] = new Array(BINS);

  constructor(
    private readonly terrain: Terrain,
    private readonly lamp: THREE.Vector3,
    /** The farthest distance sampled along each direction. */
    readonly reach: number,
  ) {}

  /** Still right for this land, lamp position and reach. */
  fits(terrain: Terrain, lamp: THREE.Vector3, reach: number): boolean {
    return terrain === this.terrain && lamp.distanceToSquared(this.lamp) < 1e-8 && reach <= this.reach;
  }

  column(bin: number): Float32Array {
    let c = this.columns[bin];
    if (c) return c;
    c = new Float32Array(DEPTH);
    const a = (bin / BINS) * TURN;
    const cx = Math.cos(a),
      cz = Math.sin(a);
    let highest = -Infinity;
    for (let n = 0; n < DEPTH; n++) {
      const d = ((n + 0.5) / DEPTH) * this.reach;
      const s = sampleSurface(this.terrain, this.lamp.x + d * cx, this.lamp.z + d * cz);
      if (s) highest = Math.max(highest, (s.y - this.lamp.y) / d);
      c[n] = highest;
    }
    this.columns[bin] = c;
    return c;
  }
}

/** The wedge along +X from the lamp: top and bottom faces and its two sides. */
function wedgeGeometry(L: number): THREE.BufferGeometry {
  const positions: number[] = [];
  /** 1 on the wedge's two upright sides, 0 on its top and bottom. */
  const sides: number[] = [];
  const arcSegments = 8;
  const rings = 12;
  const point = (r: number, a: number, slope: number) => [r * Math.cos(a), slope * r, r * Math.sin(a)];
  const quad = (p: number[][], side = 0) => {
    for (const [i, j, k] of [
      [0, 1, 2],
      [0, 2, 3],
    ])
      positions.push(...p[i], ...p[j], ...p[k]);
    for (let n = 0; n < 6; n++) sides.push(side);
  };
  const half = BEAM_HALF_ANGLE;
  for (let ri = 0; ri < rings; ri++) {
    const r0 = (L * ri) / rings;
    const r1 = (L * (ri + 1)) / rings;
    for (let s = 0; s < arcSegments; s++) {
      const a0 = -half + (2 * half * s) / arcSegments;
      const a1 = -half + (2 * half * (s + 1)) / arcSegments;
      for (const slope of [TOP_SLOPE, BOTTOM_SLOPE])
        quad([point(r0, a0, slope), point(r1, a0, slope), point(r1, a1, slope), point(r0, a1, slope)]);
    }
    for (const a of [-half, half]) {
      quad([point(r0, a, TOP_SLOPE), point(r1, a, TOP_SLOPE), point(r1, a, BOTTOM_SLOPE), point(r0, a, BOTTOM_SLOPE)], 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(sides, 1));
  return g;
}

const VERTEX = /* glsl */ `
  attribute float side;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying float vSide;
  void main() {
    vLocal = position;
    vSide = side;
    vec4 w = modelMatrix * vec4( position, 1.0 );
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uNear;
  uniform float uLength;
  uniform float uHalf;
  uniform float uOpacity;
  uniform float uTime;
  uniform sampler2D uHorizon;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying float vSide;

  float hash( vec3 p ) {
    p = fract( p * 0.3183099 + 0.1 );
    p *= 17.0;
    return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
  }
  float noise( vec3 x ) {
    vec3 i = floor( x );
    vec3 f = fract( x );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( hash( i ), hash( i + vec3( 1, 0, 0 ) ), f.x ),
                     mix( hash( i + vec3( 0, 1, 0 ) ), hash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                mix( mix( hash( i + vec3( 0, 0, 1 ) ), hash( i + vec3( 1, 0, 1 ) ), f.x ),
                     mix( hash( i + vec3( 0, 1, 1 ) ), hash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  }

  void main() {
    float r = max( length( vLocal.xz ), 1e-3 );
    float u = clamp( atan( vLocal.z, vLocal.x ) / uHalf * 0.5 + 0.5, 0.0, 1.0 );
    float v = clamp( r / uLength, 0.0, 1.0 );
    float fade = ( 1.0 - v ) * ( 1.0 - v );
    // Soft edges, brightest along the middle: across the beam on its top and bottom, and
    // from top to bottom on its upright sides (what shows when it is seen side-on).
    float across = 1.0 - abs( u * 2.0 - 1.0 );
    float h = clamp( ( vLocal.y / r - ${BOTTOM_SLOPE.toFixed(3)} ) / ${(TOP_SLOPE - BOTTOM_SLOPE).toFixed(3)}, 0.0, 1.0 );
    float down = 1.0 - abs( h * 2.0 - 1.0 );
    float profile = mix( smoothstep( 0.0, 0.35, across ) * ( 0.55 + 0.45 * across ),
                         smoothstep( 0.0, 0.6, down ) * 0.8, vSide );
    // Shadow: the share of the beam's depth above the land's highest slope so far.
    float horizon = texture2D( uHorizon, vec2( u, v ) ).r * ${(2 * SLOPE_RANGE).toFixed(1)} - ${SLOPE_RANGE.toFixed(1)};
    float lit = clamp( ( ${TOP_SLOPE.toFixed(3)} - horizon ) / ${(TOP_SLOPE - BOTTOM_SLOPE).toFixed(3)}, 0.0, 1.0 );
    lit = mix( 0.08, 1.0, lit );
    // Drifting haze and sparks of dust catching the light.
    vec3 drift = vec3( uTime * 0.05, -uTime * 0.12, uTime * 0.08 );
    float wisps = noise( vWorld * 0.6 + drift );
    float specks = smoothstep( 0.82, 0.97, noise( vWorld * 5.0 + drift * 3.0 ) );
    float shine = 0.7 + 0.6 * wisps + 2.5 * specks * ( 1.0 - v );
    gl_FragColor = vec4( uNear * fade * profile * lit * shine * uOpacity, 1.0 );
  }`;
