import * as THREE from 'three';
import { RELAY_HEIGHT } from '../core/constants';
import { lampPoint } from '../core/keeper';
import { Rng } from '../core/rng';
import { cellTop } from '../core/surface';
import { type World, keeperLamp } from '../core/world';
import { access } from './access';

/** Points along each arc. */
const SEGMENTS = 48;
/** Times a second the arc's jagged path changes. */
const FLICKER_RATE = 14;
/** Seconds an arc takes to snap and pull back once its Relay is drained. */
const SNAP_TIME = 0.9;
/** Energy flowing to the Keeper: pulses per arc and their speed (arc lengths per second). */
const PULSES = 2;
const PULSE_SPEED = 0.22;
/** Additive gold, in linear light: faint along the arc, bright enough in a pulse to glow. */
const GOLD = new THREE.Color(1, 0.72, 0.28);
const BASE = 0.07;
const PULSE = 1.2;

interface Strand {
  line: THREE.Line;
  positions: Float32Array;
  colors: Float32Array;
  /** Current jagged offsets per point (side, up), rerolled at FLICKER_RATE. */
  jag: Float32Array;
  weight: number;
}

interface Arc {
  relay: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  side: THREE.Vector3;
  up: THREE.Vector3;
  lift: number;
  strands: Strand[];
  /** Seconds since the Relay was drained; null while it still feeds the Keeper. */
  snap: number | null;
  phase: number;
}

/**
 * The Keeper's power made visible: a faint, flickering arc from each Relay's core to the
 * Keeper's lamp, with pulses of light running along it to the Keeper. Draining a Relay snaps
 * its arc: it flares, breaks in the middle and pulls back to both ends.
 */
export class RelayArcs {
  readonly group = new THREE.Group();
  private arcs: Arc[] = [];
  private readonly rng = new Rng(0xa2c5);
  private last = 0;
  private flicker = 0;
  private readonly p = new THREE.Vector3();

  /** Call when the level loads. */
  build(world: World): void {
    this.dispose();
    const lamp = keeperLamp(world);
    const k = lampPoint(world, lamp);
    const to = new THREE.Vector3(k.x, k.y, k.z);
    world.relays.forEach((relay, i) => {
      if (relay.drained) return;
      const top = cellTop(world.terrain, relay.cell);
      const from = new THREE.Vector3(top.x, top.y + RELAY_HEIGHT + 0.25, top.z);
      const dir = to.clone().sub(from);
      const length = dir.length();
      dir.normalize();
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(side, dir).normalize();
      const strands = [1, 0.4].map((weight) => this.strand(weight));
      this.arcs.push({ relay: i, from, to, side, up, lift: length * 0.12, strands, snap: null, phase: this.rng.next() });
    });
    for (const arc of this.arcs) this.reroll(arc);
  }

  private strand(weight: number): Strand {
    const positions = new Float32Array((SEGMENTS + 1) * 3);
    const colors = new Float32Array((SEGMENTS + 1) * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const line = new THREE.Line(
      g,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    line.frustumCulled = false;
    this.group.add(line);
    return { line, positions, colors, jag: new Float32Array((SEGMENTS + 1) * 2), weight };
  }

  /** A new jagged path: random kinks, larger in the middle, none at the ends. */
  private reroll(arc: Arc): void {
    const wild = arc.snap === null ? 1 : 3;
    for (const s of arc.strands) {
      let a = 0, b = 0;
      for (let i = 0; i <= SEGMENTS; i++) {
        const t = i / SEGMENTS;
        const env = Math.sin(Math.PI * t);
        a = a * 0.6 + this.rng.range(-1, 1) * 0.4;
        b = b * 0.6 + this.rng.range(-1, 1) * 0.4;
        s.jag[i * 2] = a * 0.18 * env * wild / s.weight ** 0.5;
        s.jag[i * 2 + 1] = b * 0.18 * env * wild / s.weight ** 0.5;
      }
    }
  }

  /** Call every frame. */
  update(world: World, time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    const still = access.reducedMotion;
    this.flicker += dt;
    const reroll = !still && this.flicker > 1 / FLICKER_RATE;
    if (reroll) this.flicker = 0;

    for (const arc of this.arcs) {
      if (arc.snap === null && world.relays[arc.relay]?.drained) arc.snap = 0;
      else if (arc.snap !== null) arc.snap += dt;
      const p = arc.snap === null ? 0 : Math.min(1, arc.snap / (still ? 0.001 : SNAP_TIME));
      const gone = p >= 1;
      for (const s of arc.strands) s.line.visible = !gone;
      if (gone) continue;
      if (reroll) this.reroll(arc);
      // While snapping: a flare, and each half pulling back toward its own end.
      const flare = arc.snap === null ? 0 : 3 * (1 - p) ** 2;
      const keepNear = 0.5 * (1 - p);
      const hum = still ? 1 : 0.75 + 0.25 * Math.sin(time * 23 + arc.phase * 9) * Math.sin(time * 7.1);
      for (const s of arc.strands) {
        for (let i = 0; i <= SEGMENTS; i++) {
          const t = i / SEGMENTS;
          const jagScale = still ? 0 : 1;
          this.p
            .lerpVectors(arc.from, arc.to, t)
            .addScaledVector(arc.up, arc.lift * 4 * t * (1 - t) + s.jag[i * 2 + 1] * jagScale)
            .addScaledVector(arc.side, s.jag[i * 2] * jagScale);
          s.positions.set([this.p.x, this.p.y, this.p.z], i * 3);
          let light = BASE * hum;
          if (!still && arc.snap === null) {
            for (let k = 0; k < PULSES; k++) {
              const at = (time * PULSE_SPEED + arc.phase + k / PULSES) % 1;
              const d = (t - at) / 0.035;
              light += PULSE * Math.exp(-d * d);
            }
          }
          light += flare;
          const shown = arc.snap === null || t < keepNear || t > 1 - keepNear;
          const v = shown ? light * s.weight : 0;
          s.colors.set([GOLD.r * v, GOLD.g * v, GOLD.b * v], i * 3);
        }
        s.line.geometry.attributes.position.needsUpdate = true;
        s.line.geometry.attributes.color.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const arc of this.arcs) for (const s of arc.strands) {
      s.line.geometry.dispose();
      (s.line.material as THREE.Material).dispose();
    }
    this.group.clear();
    this.arcs = [];
  }
}
