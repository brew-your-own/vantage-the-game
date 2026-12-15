import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2, Rng } from '../core/rng';

/**
 * Moss as small crystal trees: faceted, partly see-through, lit from inside. Each tree is a
 * merged crystal shell, a merged bright core (it shows through the shell and blooms) and a
 * few motes of light. Pure geometry, no materials, so it is testable without WebGL.
 */

export const MOSS_VARIANTS = ['sapling', 'druse', 'coral', 'lantern', 'fir'] as const;
export type MossVariant = (typeof MOSS_VARIANTS)[number];

/** Distinct shapes kept per variant; every moss reuses one, so rebuilds build nothing. */
export const SHAPES_PER_VARIANT = 6;

/** A mote of light: where it hovers, its size (0: halo only), halo size and bob amplitude. */
export interface MossBead {
  pos: THREE.Vector3;
  size: number;
  halo: number;
  bob: number;
}

export interface MossShape {
  shell: THREE.BufferGeometry;
  core: THREE.BufferGeometry;
  beads: MossBead[];
  /** Highest point, motes included at the top of their bob. */
  height: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const dirAt = (a: number, tilt: number) => V(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));

/** Non-indexed, position and normal only, so different primitives merge. */
function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  return out;
}

function place(g: THREE.BufferGeometry, from: THREE.Vector3, dir: THREE.Vector3, spin = 0): THREE.BufferGeometry {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  if (spin) q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
  return g.applyMatrix4(new THREE.Matrix4().compose(from, q, V(1, 1, 1)));
}

/** A hexagonal crystal along +y from the origin: flared foot, straight body, pointed tip. */
function crystalGeometry(r: number, len: number, tip: number): THREE.BufferGeometry {
  const body = Math.max(len - tip, 0.001);
  const P = (x: number, y: number) => new THREE.Vector2(x, y);
  return new THREE.LatheGeometry([P(0, 0), P(r * 0.75, 0), P(r, body * 0.2), P(r * 0.92, body), P(0, len)], 6);
}

/** Collects one tree's parts, then merges them. */
class Kit {
  readonly shell: THREE.BufferGeometry[] = [];
  readonly core: THREE.BufferGeometry[] = [];
  readonly beads: MossBead[] = [];
  private readonly rng: Rng;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  r(a = 0, b = 1): number {
    return this.rng.range(a, b);
  }

  chance(p: number): boolean {
    return this.rng.next() < p;
  }

  /** A crystal from `from` along `dir`; returns its tip. */
  crystal(
    from: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    r: number,
    o: { tip?: number; core?: boolean; coreR?: number } = {},
  ): THREE.Vector3 {
    const d = dir.clone().normalize();
    const tip = o.tip ?? r * 1.8;
    this.shell.push(place(crystalGeometry(r, len, tip), from, d, this.r(0, 1)));
    if (o.core !== false) {
      const cr = r * (o.coreR ?? 0.32);
      const cl = len - tip * 0.4;
      this.core.push(place(new THREE.CylinderGeometry(cr * 0.7, cr, cl, 4).translate(0, cl / 2, 0), from, d));
    }
    return from.clone().addScaledVector(d, len);
  }

  bead(pos: THREE.Vector3, size: number, halo: number, bob = 0.03): void {
    this.beads.push({ pos, size, halo, bob });
  }

  build(): MossShape {
    const shell = mergeGeometries(this.shell.map(clean));
    const core = mergeGeometries(this.core.map(clean));
    shell.computeBoundingBox();
    core.computeBoundingBox();
    let height = Math.max(shell.boundingBox!.max.y, core.boundingBox!.max.y);
    for (const b of this.beads) height = Math.max(height, b.pos.y + b.size + b.bob);
    return { shell, core, beads: this.beads, height };
  }
}

const BUILDERS: Record<MossVariant, (k: Kit) => void> = {
  /** One hexagonal trunk and three or four branches, each tipped with a mote. */
  sapling(k) {
    const trunk = V(k.r(-0.15, 0.15), 1, k.r(-0.15, 0.15)).normalize();
    const L = 0.44;
    const top = k.crystal(V(), trunk, L, 0.048);
    const n = k.chance(0.5) ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const from = trunk.clone().multiplyScalar(L * (0.3 + (0.45 * i) / n));
      const end = k.crystal(from, dirAt(i * 2.4 + k.r(0, 1), k.r(0.6, 0.95)), k.r(0.15, 0.23), 0.028);
      k.bead(end, 0.026, 0.17, 0.015);
    }
    k.bead(top.add(V(0, 0.06, 0)), 0.042, 0.3, 0.025);
  },
  /** Quartz points fanned upward into a crown around a glowing heart at the root. */
  druse(k) {
    const n = 11;
    for (let i = 0; i < n; i++) {
      const th = Math.sqrt((i + 0.5) / n) * 1.2;
      const a = i * 2.39996 + k.r(0, 0.4);
      const len = (0.52 - (0.3 * th) / 1.2) * k.r(0.8, 1.05);
      k.crystal(V(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03), dirAt(a, th), len, k.r(0.034, 0.05), { coreR: 0.28 });
    }
    k.bead(V(0, 0.07, 0), 0.055, 0.5, 0);
    k.bead(V(0, 0.5, 0), 0.028, 0.2, 0.03);
  },
  /** Crystal that forks three times, thinner at each fork, a bead of light at every tip. */
  coral(k) {
    const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, r: number, depth: number): void => {
      const e = k.crystal(p, d, len, r, { tip: r * 1.3, coreR: 0.4 });
      if (!depth) {
        k.bead(e, 0.02, 0.13, 0.012);
        return;
      }
      const n = k.chance(0.35) ? 3 : 2;
      const base = k.r(0, TAU);
      for (let i = 0; i < n; i++) {
        const az = base + (i * TAU) / n + k.r(-0.4, 0.4);
        const ang = k.r(0.4, 0.7);
        const nd = d
          .clone()
          .multiplyScalar(Math.cos(ang))
          .addScaledVector(V(Math.cos(az), 0, Math.sin(az)), Math.sin(ang))
          .add(V(0, 0.25, 0))
          .normalize();
        grow(e.clone().addScaledVector(d, -r * 0.6), nd, len * k.r(0.66, 0.76), r * 0.7, depth - 1);
      }
    };
    grow(V(), V(k.r(-0.1, 0.1), 1, k.r(-0.1, 0.1)).normalize(), 0.2, 0.04, 3);
  },
  /** A short trunk holding one faceted crown with the light caught inside. */
  lantern(k) {
    const top = k.crystal(V(), V(k.r(-0.12, 0.12), 1, k.r(-0.12, 0.12)), 0.26, 0.042, { tip: 0.02 });
    for (let i = 0; i < 2; i++) {
      const a = k.r(0, TAU);
      k.crystal(V(), V(Math.cos(a), 0.7, Math.sin(a)), 0.11, 0.026, { core: false });
    }
    const c = top.add(V(0, 0.13, 0));
    k.shell.push(new THREE.IcosahedronGeometry(0.18, 0).scale(1, 1.15, 1).rotateY(k.r(0, TAU)).translate(c.x, c.y, c.z));
    k.core.push(new THREE.OctahedronGeometry(0.065, 0).translate(c.x, c.y, c.z));
    k.bead(c.clone(), 0, 0.5, 0);
    k.bead(c.clone().add(V(0.23, 0.02, 0.05)), 0.022, 0.14, 0.03);
    k.bead(c.clone().add(V(-0.17, -0.1, 0.16)), 0.018, 0.12, 0.03);
  },
  /** Three stacked hexagonal tiers round a glowing spine, a star of light on top. */
  fir(k) {
    k.crystal(V(), UP, 0.12, 0.03, { tip: 0.001, core: false });
    const tiers: [number, number, number][] = [
      [0.27, 0.22, 0.06],
      [0.2, 0.2, 0.19],
      [0.13, 0.18, 0.31],
    ];
    tiers.forEach(([r, h, y], i) =>
      k.shell.push(new THREE.ConeGeometry(r, h, 6).rotateY(i * 0.5 + k.r(0, 0.5)).translate(0, y + h / 2, 0)),
    );
    k.core.push(new THREE.CylinderGeometry(0.008, 0.014, 0.5, 4).translate(0, 0.25, 0));
    k.bead(V(0, 0.54, 0), 0.036, 0.3, 0.015);
  },
};

const cache = new Map<string, MossShape>();

/** One shape of a variant (built once, then shared: never dispose it). */
export function mossShape(variant: MossVariant, shape: number): MossShape {
  const key = `${variant}:${shape}`;
  let s = cache.get(key);
  if (!s) {
    const k = new Kit(hash2(MOSS_VARIANTS.indexOf(variant), shape, 0x4d055) * 4294967296);
    BUILDERS[variant](k);
    s = k.build();
    cache.set(key, s);
  }
  return s;
}

/** The variant and shape a moss entity wears, picked at random from its id. */
export function mossLookFor(id: number): { variant: MossVariant; shape: number; turn: number } {
  return {
    variant: MOSS_VARIANTS[Math.floor(hash2(id, 0, 29) * MOSS_VARIANTS.length)],
    shape: Math.floor(hash2(id, 1, 31) * SHAPES_PER_VARIANT),
    turn: hash2(id, 2, 37) * TAU,
  };
}

/** Whether a geometry belongs to the shared moss shapes. */
export function isMossGeometry(g: THREE.BufferGeometry): boolean {
  for (const s of cache.values()) if (s.shell === g || s.core === g) return true;
  return false;
}
