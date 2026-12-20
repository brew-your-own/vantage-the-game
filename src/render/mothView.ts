import * as THREE from 'three';
import { access, wobble } from './access';
import { mothHoverY } from '../core/sim';
import { hash2 } from '../core/rng';
import { cellTop } from '../core/surface';
import type { Moth, World } from '../core/world';
import type { WorldView } from './view';
import { context2d } from '../ui/dom';

/** Seconds a Moth's glide between tiles takes on screen. */
const GLIDE = 0.6;
/** Motes in the densest swarm. */
const MAX_MOTES = 72;

/** A round dot (white), so the motes aren't drawn as squares. */
function dotTexture(soft: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = context2d(c);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(soft ? 0.3 : 0.7, soft ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

const MOTE_MATERIAL = new THREE.PointsMaterial({
  color: 0x1c0716,
  size: 0.06,
  map: dotTexture(false),
  alphaTest: 0.5,
});
/** Swarm tints (one per swarm, from its id): eyes, glow among the motes, aura beneath. */
const TINTS = [
  { eye: 0xff4050, glow: 0xff2a48, aura: 0x7a0c30 },
  { eye: 0x5aa8ff, glow: 0x2a6aff, aura: 0x0c2a7a },
  { eye: 0x6aff7a, glow: 0x2aff5a, aura: 0x0c6a24 },
] as const;
const SOFT_DOT = dotTexture(true);

/** A swarm's glow colour, from its Moth's id. */
/** A Moth's colours, fixed by its id. */
const tintOf = (id: number) => TINTS[Math.floor(hash2(id, 0, 61) * TINTS.length)];

export function mothTint(id: number): number {
  return tintOf(id).glow;
}
const additive = { map: SOFT_DOT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false } as const;
const EYE_GEOMETRY = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0.03, 0.12, 0.05, 0.03, 0.12], 3));
  return g;
})();

interface Orbit {
  radius: number;
  speed: number;
  phase: number;
  tilt: number;
  bob: number;
}

interface SwarmObject {
  root: THREE.Group;
  motes: THREE.Points;
  /** The same motes again, as tinted glow behind the dark ones. */
  glow: THREE.Points;
  positions: Float32Array;
  orbits: Orbit[];
  eyes: THREE.Points;
  aura: THREE.Sprite;
  /** Seconds between blinks, from the Moth's id. */
  blinkEvery: number;
  /** Its own materials (tinted, pulsing), disposed with it. */
  materials: THREE.Material[];
  pulseRate: number;
}

function createSwarm(id: number): SwarmObject {
  const root = new THREE.Group();
  const positions = new Float32Array(MAX_MOTES * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const motes = new THREE.Points(geometry, MOTE_MATERIAL);
  motes.frustumCulled = false;
  const orbits = Array.from({ length: MAX_MOTES }, (_, i) => ({
    // Most motes churn close in, a few stray out: a dense core with ragged edges.
    radius: 0.15 + 0.85 * hash2(id, i, 31) ** 1.8,
    speed: (1.5 + 2.5 * hash2(id, i, 37)) * (hash2(id, i, 41) < 0.5 ? -1 : 1),
    phase: hash2(id, i, 43) * Math.PI * 2,
    tilt: (hash2(id, i, 47) - 0.5) * 2.2,
    bob: hash2(id, i, 53) * Math.PI * 2,
  }));
  const tint = tintOf(id);
  const eyeMat = new THREE.PointsMaterial({ ...additive, color: tint.eye, size: 0.13 });
  const glowMat = new THREE.PointsMaterial({ ...additive, color: tint.glow, size: 0.12, opacity: 0.5 });
  const auraMat = new THREE.SpriteMaterial({ ...additive, color: tint.aura, opacity: 0.4 });
  const glow = new THREE.Points(geometry, glowMat);
  glow.frustumCulled = false;
  const eyes = new THREE.Points(EYE_GEOMETRY, eyeMat);
  const aura = new THREE.Sprite(auraMat);
  root.add(aura, glow, motes, eyes);
  return {
    root,
    motes,
    glow,
    positions,
    orbits,
    eyes,
    aura,
    blinkEvery: 3 + 3 * hash2(id, 0, 59),
    materials: [eyeMat, glowMat, auraMat],
    pulseRate: 1.8 + 1.2 * hash2(id, 0, 67),
  };
}

/**
 * Moths, drawn as swarms: a churning cloud of dark motes glowing red, blue or green, with a
 * pair of eyes in the same tint and a pulsing aura. The cloud grows denser and wider with the
 * Moth's energy, so a fat one looks like the threat it is.
 */
export class MothView implements WorldView {
  readonly name = 'moths';
  readonly group = new THREE.Group();
  private readonly objects = new Map<number, SwarmObject>();

  /** Another world: its ids mean other Moths. */
  build(): void {
    this.dispose();
  }

  dispose(): void {
    for (const [id, obj] of [...this.objects]) this.drop(id, obj);
  }

  private drop(id: number, obj: SwarmObject): void {
    this.group.remove(obj.root);
    obj.motes.geometry.dispose();
    for (const m of obj.materials) m.dispose();
    this.objects.delete(id);
  }

  update(world: World, time: number): void {
    const alive = new Set<number>();
    for (const moth of world.moths) {
      alive.add(moth.id);
      let obj = this.objects.get(moth.id);
      if (!obj) {
        obj = createSwarm(moth.id);
        this.objects.set(moth.id, obj);
        this.group.add(obj.root);
      }
      this.place(world, moth, obj, time);
    }
    for (const [id, obj] of [...this.objects]) if (!alive.has(id)) this.drop(id, obj);
  }

  /** World position of a Moth right now (used for picking too). */
  static position(world: World, moth: Moth, time = 0): THREE.Vector3 {
    const t = Math.min(1, moth.clock / GLIDE);
    const e = t * t * (3 - 2 * t);
    const a = cellTop(world.terrain, moth.prevCell);
    const b = cellTop(world.terrain, moth.cell);
    const y = mothHoverY(world, moth.prevCell) * (1 - e) + mothHoverY(world, moth.cell) * e;
    return new THREE.Vector3(a.x + (b.x - a.x) * e, y + wobble(0.08 * Math.sin(time * 3 + moth.id)), a.z + (b.z - a.z) * e);
  }

  private place(world: World, moth: Moth, obj: SwarmObject, time: number): void {
    obj.root.position.copy(MothView.position(world, moth, time));
    const a = cellTop(world.terrain, moth.prevCell);
    const b = cellTop(world.terrain, moth.cell);
    if (moth.prevCell !== moth.cell) obj.root.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);

    const energy = Math.min(moth.energy, 6);
    const count = Math.min(MAX_MOTES, 22 + 9 * energy);
    const size = 0.2 + 0.04 * energy;
    // The swarm keeps churning with reduced motion, slowly: it is recognisable by it.
    const t = time * (access.reducedMotion ? 0.25 : 1);
    const p = obj.positions;
    for (let i = 0; i < count; i++) {
      const o = obj.orbits[i];
      const ang = t * o.speed + o.phase;
      const r = o.radius * size * (1 + 0.15 * Math.sin(t * 2.3 + o.bob));
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const y = Math.sin(t * 1.7 + o.bob) * r * 0.35;
      // Tilt each mote's orbit about the forward axis, so the cloud is round, not a disc.
      const c = Math.cos(o.tilt),
        s = Math.sin(o.tilt);
      p[i * 3] = x * c - y * s;
      p[i * 3 + 1] = x * s + y * c;
      p[i * 3 + 2] = z;
    }
    obj.motes.geometry.setDrawRange(0, count);
    obj.motes.geometry.attributes.position.needsUpdate = true;

    obj.eyes.position.z = size * 0.4;
    obj.eyes.visible = (time + obj.blinkEvery * 0.5) % obj.blinkEvery > 0.14;
    // A slow glowing pulse, each swarm at its own rate (steady with reduced motion).
    const pulse = access.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * obj.pulseRate + moth.id);
    obj.aura.scale.setScalar(size * (3.2 + 0.8 * pulse));
    (obj.aura.material as THREE.SpriteMaterial).opacity = 0.3 + 0.4 * pulse;
    (obj.glow.material as THREE.PointsMaterial).opacity = 0.3 + 0.5 * pulse;
  }
}
