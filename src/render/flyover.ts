import * as THREE from 'three';

/** One line of a tier flyover: what to frame while its words are on screen. */
export interface Shot {
  /** Points to frame (world units). Empty: the whole island. */
  points: THREE.Vector3[];
  /** How much around the points to keep in view, at least (world units). */
  radius?: number;
  /** Seconds on screen. */
  seconds: number;
}

/** Seconds the camera takes to glide from one shot to the next. */
const GLIDE = 1.8;
/** How far the camera drifts round its subject during a shot, radians per second. */
const DRIFT = 0.05;
/** Looking down on the subject (radians): steeper for the whole island. */
const PITCH = 0.62;
const ISLAND_PITCH = 0.95;

/** A shot's framing: where the camera is and what it looks at, `t` seconds into it. */
interface Framing {
  centre: THREE.Vector3;
  distance: number;
  pitch: number;
  /** Bearing the camera looks from at the shot's start. */
  bearing: number;
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** Seconds to leave a line of commentary on screen: long enough to read it. */
export const readingTime = (text: string) => Math.min(9, Math.max(4.5, 2.5 + text.length / 20));

/**
 * The camera of a tier flyover: one framing per shot, the camera gliding between them and
 * drifting slowly round each subject. With reduced motion it cuts from shot to shot and holds
 * still.
 */
export class TierFlyover {
  private readonly framings: Framing[];
  private readonly starts: number[] = [];
  readonly duration: number;
  private t = 0;
  /** Where the camera was when the flyover began: the first shot glides in from it. */
  private readonly from: { position: THREE.Vector3; look: THREE.Vector3 };

  constructor(
    readonly shots: readonly Shot[],
    island: { center: THREE.Vector3; radius: number },
    camera: THREE.Camera,
    private readonly still = false,
  ) {
    let bearing = Math.atan2(camera.position.z - island.center.z, camera.position.x - island.center.x);
    this.framings = shots.map((s) => {
      const f = frame(s, island, bearing);
      bearing = f.bearing;
      return f;
    });
    let at = 0;
    for (const s of shots) {
      this.starts.push(at);
      at += s.seconds;
    }
    this.duration = at;
    const look = new THREE.Vector3();
    camera.getWorldDirection(look).multiplyScalar(10).add(camera.position);
    this.from = { position: camera.position.clone(), look };
  }

  /** The shot on screen, or -1 once the flyover is over. */
  get shot(): number {
    if (this.t >= this.duration) return -1;
    let i = 0;
    while (i + 1 < this.starts.length && this.t >= this.starts[i + 1]) i++;
    return i;
  }

  get done(): boolean {
    return this.t >= this.duration;
  }

  /** Advances the flyover and places the camera. */
  update(dt: number, camera: THREE.PerspectiveCamera): void {
    this.t = Math.min(this.duration, this.t + dt);
    const i = Math.max(0, this.shot === -1 ? this.shots.length - 1 : this.shot);
    const into = this.t - this.starts[i];
    const here = this.place(i, into);
    const glide = this.still ? 0 : GLIDE;
    if (into < glide) {
      const prev = i === 0 ? this.from : this.place(i - 1, this.shots[i - 1].seconds);
      const k = smooth(into / glide);
      here.position.lerpVectors(prev.position, here.position, k);
      here.look.lerpVectors(prev.look, here.look, k);
    }
    camera.position.copy(here.position);
    camera.lookAt(here.look);
  }

  /** The camera `into` seconds into shot `i`, without the glide. */
  private place(i: number, into: number): { position: THREE.Vector3; look: THREE.Vector3 } {
    const f = this.framings[i];
    const bearing = f.bearing + (this.still ? 0 : DRIFT * into);
    const flat = f.distance * Math.cos(f.pitch);
    const position = new THREE.Vector3(
      f.centre.x + flat * Math.cos(bearing),
      f.centre.y + f.distance * Math.sin(f.pitch),
      f.centre.z + flat * Math.sin(bearing),
    );
    return { position, look: f.centre.clone() };
  }
}

/**
 * Frames a shot: its points' centre, far enough to hold them all, seen from outside the
 * island (looking in across it) when the subject is off-centre, else from `bearing`.
 */
function frame(s: Shot, island: { center: THREE.Vector3; radius: number }, bearing: number): Framing {
  if (s.points.length === 0) {
    return { centre: island.center.clone(), distance: island.radius * 1.55, pitch: ISLAND_PITCH, bearing };
  }
  const centre = new THREE.Vector3();
  for (const p of s.points) centre.add(p);
  centre.divideScalar(s.points.length);
  let spread = s.radius ?? 0;
  for (const p of s.points) spread = Math.max(spread, p.distanceTo(centre));
  const off = Math.hypot(centre.x - island.center.x, centre.z - island.center.z);
  const outward = off > island.radius * 0.2 ? Math.atan2(centre.z - island.center.z, centre.x - island.center.x) : bearing;
  // A 70° field of view: about 1.4 times the spread keeps it all in, plus room to breathe.
  return { centre, distance: Math.max(9, spread * 1.6 + 6), pitch: PITCH, bearing: outward };
}
