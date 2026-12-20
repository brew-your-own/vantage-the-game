import * as THREE from 'three';
import type { World } from '../core/world';
import type { WorldView } from './view';
import { context2d } from '../ui/dom';

/** Seconds a mote of harvested energy takes to fly into the Wisp. */
export const MOTE_FLIGHT = 0.6;
/** Seconds between the units of energy of one harvest arriving. */
export const MOTE_STAGGER = 0.12;
/** Motes drawn per unit of energy. */
const MOTES_PER_UNIT = 5;
/** Seconds a transfer's streak takes to cross. */
const STREAK_TIME = 0.32;

type Vec3 = { x: number; y: number; z: number };
const V = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);

const GLOW = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = context2d(c);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

function glowSprite(color: THREE.ColorRepresentation): THREE.Sprite {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
}

/** One glowing particle on its way somewhere. `step` returns false when it is done. */
interface Particle {
  sprite: THREE.Sprite;
  step(dt: number): boolean;
  /** Seconds left before it is removed whatever `step` says (a safety net). */
  ttl: number;
}

/** The longest any effect's particle may live. */
const MAX_LIFE = 4;

/**
 * Feedback for what the player does, drawn in the world: energy motes flying from a
 * harvested object into the Wisp, a streak of light along a transfer, a Relay's core
 * imploding, and a burst of light from the summit when the level is won.
 */
export class ActionFx implements WorldView {
  readonly name = 'fx';
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  /** Seconds of effects time; every effect measures its age from this one clock. */
  private now = 0;

  private add(sprite: THREE.Sprite, step: (dt: number) => boolean): void {
    this.group.add(sprite);
    this.particles.push({ sprite, step, ttl: MAX_LIFE });
  }

  /**
   * Energy motes from `from` into the Wisp (`target` is asked every frame, since the camera
   * may move). `onUnit` is called as each unit of energy arrives.
   */
  harvest(from: Vec3, units: number, color: THREE.ColorRepresentation, target: () => THREE.Vector3, onUnit: () => void): void {
    const start = V(from);
    for (let u = 0; u < units; u++) {
      for (let k = 0; k < MOTES_PER_UNIT; k++) {
        const lead = k === 0;
        const delay = u * MOTE_STAGGER + (lead ? 0 : Math.random() * 0.08);
        const flight = MOTE_FLIGHT * (lead ? 1 : 0.8 + Math.random() * 0.2);
        const scatter = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(0.4);
        const bend = new THREE.Vector3(Math.random() - 0.5, 0.6 + Math.random() * 0.6, Math.random() - 0.5);
        const sprite = glowSprite(color);
        sprite.visible = false;
        const p0 = start.clone().add(scatter);
        const born = this.now + delay;
        const ctrl = new THREE.Vector3();
        const end = new THREE.Vector3();
        this.add(sprite, () => {
          const age = this.now - born;
          if (age < 0) return true;
          const t = Math.min(1, age / flight);
          // Rises off the object, then is drawn in faster and faster.
          const e = t * t;
          end.copy(target());
          ctrl.lerpVectors(p0, end, 0.35).add(bend);
          const a = 1 - e;
          sprite.position
            .set(0, 0, 0)
            .addScaledVector(p0, a * a)
            .addScaledVector(ctrl, 2 * a * e)
            .addScaledVector(end, e * e);
          sprite.visible = true;
          sprite.scale.setScalar((lead ? 0.22 : 0.14) * (1 - 0.6 * t) * Math.min(1, age * 8));
          if (t < 1) return true;
          if (lead) onUnit();
          return false;
        });
      }
    }
  }

  /**
   * A streak of light from the old body to the new one (`target`: where the Wisp is now). It
   * thins and fades as it reaches the Wisp, so in first person it never covers the view.
   */
  transfer(from: Vec3, target: () => THREE.Vector3): void {
    const start = V(from);
    const trail = 14;
    const born = this.now;
    const head = new THREE.Vector3();
    for (let i = 0; i < trail; i++) {
      const sprite = glowSprite(i === 0 ? 0xf0fbff : 0x8fe6ff);
      const lag = i * 0.018;
      this.add(sprite, () => {
        const t = Math.max(0, Math.min(1, (this.now - born - lag) / STREAK_TIME));
        const e = t * t * (3 - 2 * t);
        head.lerpVectors(start, target(), e);
        head.y += Math.sin(Math.PI * e) * 0.5;
        sprite.position.copy(head);
        const fade = 1 - i / trail;
        sprite.scale.setScalar((i === 0 ? 0.5 : 0.36) * fade * (1 - 0.85 * e));
        (sprite.material as THREE.SpriteMaterial).opacity = fade * (1 - e * e);
        return t < 1;
      });
    }
  }

  /** Light rushing into a point, then a flash there (a Relay's core giving up its energy). */
  implode(at: Vec3, color: THREE.ColorRepresentation): void {
    const centre = V(at);
    for (let k = 0; k < 24; k++) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const r0 = 0.8 + Math.random() * 0.6;
      const sprite = glowSprite(color);
      const born = this.now + Math.random() * 0.1;
      this.add(sprite, () => {
        const age = this.now - born;
        const t = Math.max(0, Math.min(1, age / 0.45));
        sprite.position.copy(centre).addScaledVector(dir, r0 * (1 - t * t));
        sprite.scale.setScalar(0.16 * (0.4 + t));
        sprite.visible = age >= 0;
        return t < 1;
      });
    }
    this.flash(centre, color, 0.45, 2.2);
  }

  /** Light pouring up from the summit when the level is won. */
  summit(at: Vec3): void {
    const base = V(at);
    for (let k = 0; k < 70; k++) {
      const sprite = glowSprite([0xffe27a, 0xd0ff70, 0x8fe6ff][k % 3]);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.5;
      const speed = 1.5 + Math.random() * 3;
      const swirl = (Math.random() - 0.5) * 3;
      const born = this.now + Math.random() * 0.8;
      this.add(sprite, () => {
        const age = this.now - born;
        sprite.visible = age >= 0;
        if (age < 0) return true;
        const ang = a + swirl * age;
        const rr = r + age * 0.4;
        sprite.position.set(base.x + Math.cos(ang) * rr, base.y + speed * age, base.z + Math.sin(ang) * rr);
        sprite.scale.setScalar(0.18 * Math.max(0, 1 - age / 2.2));
        return age < 2.2;
      });
    }
    this.flash(base, 0xfff1b0, 0.8, 4);
  }

  /** A soft flash of light at a point, growing and fading over `time`. */
  flash(at: THREE.Vector3, color: THREE.ColorRepresentation, time: number, size: number): void {
    const sprite = glowSprite(color);
    sprite.position.copy(at);
    const born = this.now;
    this.add(sprite, () => {
      const t = Math.min(1, (this.now - born) / time);
      sprite.scale.setScalar(size * (0.3 + 0.7 * t));
      (sprite.material as THREE.SpriteMaterial).opacity = (1 - t) ** 2;
      return t < 1;
    });
  }

  /** Call every frame. */
  update(_world: World, _time: number, dt: number): void {
    this.now += dt;
    this.particles = this.particles.filter((p) => {
      p.ttl -= dt;
      if (p.ttl > 0 && p.step(dt)) return true;
      this.group.remove(p.sprite);
      p.sprite.material.dispose();
      return false;
    });
  }

  /** A new world: drops everything in flight. */
  build(): void {
    this.dispose();
  }

  dispose(): void {
    for (const p of this.particles) {
      this.group.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.particles = [];
  }
}
