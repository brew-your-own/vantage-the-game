import * as THREE from 'three';
import { HEX_SIZE, LEVEL_HEIGHT } from '../core/constants';
import { hexToWorld } from '../core/hex';
import { Rng } from '../core/rng';
import { APOTHEM } from '../core/surface';
import type { Terrain } from '../core/terrain';
import { BASE_Y } from './terrainMesh';
import { Weather } from './weather';

/** Cloud layers under the floating island: height below its base, scale and drift speed. */
const LAYERS = [
  { below: 2.5, scale: 0.07, speed: 0.012, opacity: 0.8 },
  { below: 7, scale: 0.035, speed: 0.006, opacity: 0.65 },
];
/** Grit falling off the island's edges. */
const GRIT = { count: 260, fall: 9, color: new THREE.Color(0.4, 0.36, 0.3) };

/**
 * What lies around the floating island: banks of cloud below it, drifting slowly, grit
 * that crumbles off its edges and falls away into them, and the palette's weather.
 */
export class IslandDressing {
  readonly group = new THREE.Group();
  readonly weather = new Weather();
  private readonly clouds: THREE.Mesh[] = [];
  private readonly cloudUniforms = {
    uColor: { value: new THREE.Color() },
    uCenter: { value: new THREE.Vector2() },
    uRadius: { value: 25 },
    uTime: { value: 0 },
  };
  private readonly grit: THREE.Points;
  private readonly gritPos = new Float32Array(GRIT.count * 3);
  private readonly gritCol = new Float32Array(GRIT.count * 3);
  /** Per grain: where it broke off (x, y, z), its outward drift (dx, dz), speed and age. */
  private grains: { x: number; y: number; z: number; dx: number; dz: number; speed: number; age: number }[] = [];
  /** Points on the island's rim grit can fall from: x, top y, z and the outward direction. */
  private rim: { x: number; y: number; z: number; ox: number; oz: number }[] = [];
  private readonly rng = new Rng(0x9e17);
  private last = 0;

  constructor() {
    for (const layer of LAYERS) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...this.cloudUniforms,
          uScale: { value: layer.scale },
          uSpeed: { value: layer.speed },
          uOpacity: { value: layer.opacity },
        },
        vertexShader: CLOUD_VERTEX,
        fragmentShader: CLOUD_FRAGMENT,
        transparent: true,
        depthWrite: false,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
      plane.userData.below = layer.below;
      plane.renderOrder = -5;
      this.clouds.push(plane);
      this.group.add(plane);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.gritPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.gritCol, 3));
    this.grit = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.045,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.grit.frustumCulled = false;
    this.group.add(this.grit, this.weather.group);
  }

  /** Cloud colour: the haze, lifted as if lit from above. */
  setHaze(haze: THREE.Color): void {
    this.cloudUniforms.uColor.value.copy(haze).multiplyScalar(2.4).addScalar(0.02);
  }

  /** Places the clouds under the island. */
  place(center: THREE.Vector3, radius: number): void {
    this.cloudUniforms.uCenter.value.set(center.x, center.z);
    this.cloudUniforms.uRadius.value = radius;
    for (const plane of this.clouds) {
      plane.position.set(center.x, BASE_Y - plane.userData.below, center.z);
      plane.scale.setScalar(radius * 9);
    }
  }

  /** The island's rim, for the grit (call when the land changes). */
  setTerrain(terrain: Terrain): void {
    const { grid, heights } = terrain;
    this.rim = [];
    for (let i = 0; i < grid.count; i++) {
      const c = hexToWorld(grid.cells[i].q, grid.cells[i].r, HEX_SIZE);
      for (let e = 0; e < 6; e++) {
        if (grid.neighbor(i, e) >= 0) continue;
        const a = (e * Math.PI) / 3;
        const ox = Math.cos(a),
          oz = Math.sin(a);
        this.rim.push({ x: c.x + ox * APOTHEM, y: heights[i] * LEVEL_HEIGHT, z: c.z + oz * APOTHEM, ox, oz });
      }
    }
    this.grains = Array.from({ length: GRIT.count }, () => this.newGrain(true));
    this.weather.setTerrain(terrain);
  }

  private newGrain(anywhere: boolean) {
    const r = this.rng;
    const p = this.rim.length ? this.rim[Math.floor(r.next() * this.rim.length)] : { x: 0, y: 0, z: 0, ox: 0, oz: 0 };
    const along = r.range(-0.5, 0.5);
    // Breaks off anywhere down the island's side, mostly near the top.
    const y = p.y - (p.y - BASE_Y) * r.next() ** 2;
    return {
      x: p.x - p.oz * along + p.ox * 0.03,
      y,
      z: p.z + p.ox * along + p.oz * 0.03,
      dx: p.ox * r.range(0.02, 0.12),
      dz: p.oz * r.range(0.02, 0.12),
      speed: r.range(0.25, 0.9),
      age: anywhere ? r.range(0, 6) : 0,
    };
  }

  /** Call every frame with the camera's position; `moving` false holds everything still (reduced motion). */
  update(time: number, moving: boolean, eye: THREE.Vector3): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    if (moving) this.cloudUniforms.uTime.value = time;
    this.weather.update(dt, time, moving, eye);
    this.grit.visible = moving && this.rim.length > 0;
    if (!this.grit.visible) return;
    for (let k = 0; k < this.grains.length; k++) {
      let g = this.grains[k];
      g.age += dt;
      const drop = g.speed * g.age + 0.35 * g.age * g.age;
      if (drop > GRIT.fall) {
        g = this.grains[k] = this.newGrain(false);
      }
      const d = g.speed * g.age + 0.35 * g.age * g.age;
      this.gritPos.set([g.x + g.dx * g.age, g.y - d, g.z + g.dz * g.age], k * 3);
      // Catches the light as it breaks off, then dims as it falls away.
      const fade = Math.min(1, g.age * 3) * (1 - d / GRIT.fall);
      this.gritCol.set([GRIT.color.r * fade, GRIT.color.g * fade, GRIT.color.b * fade], k * 3);
    }
    this.grit.geometry.attributes.position.needsUpdate = true;
    this.grit.geometry.attributes.color.needsUpdate = true;
  }
}

const CLOUD_VERTEX = /* glsl */ `
  varying vec2 vXZ;
  void main() {
    vec4 w = modelMatrix * vec4( position, 1.0 );
    vXZ = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const CLOUD_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec2 uCenter;
  uniform float uRadius;
  uniform float uTime;
  uniform float uScale;
  uniform float uSpeed;
  uniform float uOpacity;
  varying vec2 vXZ;

  float cHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float cNoise( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( cHash( i ), cHash( i + vec2( 1.0, 0.0 ) ), f.x ),
                mix( cHash( i + vec2( 0.0, 1.0 ) ), cHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
  float fbm( vec2 p ) {
    float v = 0.0, a = 0.5;
    for ( int i = 0; i < 5; i++ ) { v += a * cNoise( p ); p = p * 2.03 + 17.0; a *= 0.5; }
    return v;
  }

  void main() {
    vec2 p = vXZ * uScale + vec2( uTime * uSpeed, uTime * uSpeed * 0.6 );
    float n = fbm( p );
    float density = smoothstep( 0.42, 0.72, n );
    // Thins out far from the island, so the bank has no edge.
    float dist = length( vXZ - uCenter );
    float reach = 1.0 - smoothstep( uRadius * 1.2, uRadius * 4.2, dist );
    // Brighter crowns where the bank is thickest.
    vec3 c = uColor * ( 0.7 + 0.6 * smoothstep( 0.55, 0.85, n ) );
    gl_FragColor = vec4( c, density * reach * uOpacity );
    #include <colorspace_fragment>
  }`;
