import * as THREE from 'three';
import { BEAM, KEEPER_HEIGHT, RELAY_HEIGHT, SEARCH } from '../core/constants';
import { hexDistance } from '../core/hex';
import { sweepLamp } from '../core/sim';
import { cellTop } from '../core/surface';
import { type Change, type Focus, tierChanges } from '../core/tierChanges';
import { type World, keeperLamp, lampOn } from '../core/world';
import { type Shot, TierFlyover, readingTime } from '../render/flyover';
import type { VisibilityOverlay } from '../render/overlays';
import { html, setHtml } from '../ui/html';

/** A flyover shot, with the tiles it lights up. */
export type LitShot = Shot & { tiles?: Uint8Array };

/** What a flyover line shows, in the world on screen: points to frame, tiles to light up. */
export function flyoverShot(world: World, focus: Focus, seconds: number): LitShot {
  const top = (cell: number, up = 0) => {
    const c = cellTop(world.terrain, cell);
    return new THREE.Vector3(c.x, c.y + up, c.z);
  };
  const relayLampCells = world.lamps.flatMap((l) => (l.source.kind === 'relay' ? [l.cell] : []));
  const cells = world.terrain.grid.cells;
  /** The tiles within `r` of any of `around`, lit up so a small thing reads from far off. */
  const ring = (around: number[], r = 1) => {
    const tiles = new Uint8Array(cells.length);
    cells.forEach((c, i) => (tiles[i] = around.some((a) => hexDistance(c, cells[a]) <= r) ? 1 : 0));
    return tiles;
  };
  switch (focus) {
    case 'island':
      return { points: [], seconds };
    case 'relays':
      return { points: world.relays.map((r) => top(r.cell, RELAY_HEIGHT)), seconds, tiles: ring(world.relays.map((r) => r.cell)) };
    case 'relayLamps':
      return { points: relayLampCells.map((c) => top(c, RELAY_HEIGHT)), radius: 4, seconds, tiles: ring(relayLampCells) };
    case 'keeper':
      return { points: [top(world.keeper.cell, KEEPER_HEIGHT * 0.6)], radius: 5, seconds };
    case 'start':
      return { points: [top(world.player.cell, 1)], radius: 3, seconds, tiles: ring([world.player.cell], 0) };
    case 'moss': {
      const moss = world.stacks.flatMap((st, c) => (st.some((e) => e.kind === 'moss') ? [c] : []));
      // The moss nearest the start: a patch of land to look at, not the whole island.
      const near = moss.sort((a, b) => hexDistance(cells[a], cells[world.player.cell]) - hexDistance(cells[b], cells[world.player.cell]));
      return { points: near.slice(0, 6).map((c) => top(c)), radius: 5, seconds, tiles: ring(moss, 0) };
    }
    case 'reach': {
      // The Relay nearest the start, with every tile it can be drained from lit up.
      const relay = world.relays.reduce((a, b) =>
        hexDistance(cells[a.cell], cells[world.player.cell]) <= hexDistance(cells[b.cell], cells[world.player.cell]) ? a : b,
      );
      const reach = Number.isFinite(world.rules.relayReach) ? world.rules.relayReach : 0;
      const tiles = new Uint8Array(cells.length);
      cells.forEach((c, i) => (tiles[i] = hexDistance(c, cells[relay.cell]) <= reach ? 1 : 0));
      return { points: [top(relay.cell, RELAY_HEIGHT)], radius: reach * 1.2, seconds, tiles };
    }
  }
}

/**
 * The flyover between tiers: the first level of the new tier seen from the air, a line of
 * commentary per change, the camera on what each line is about. The caller puts the level's
 * world on screen first, and starts the level when it is done.
 */
export class FlyoverPlayer {
  private state: {
    cam: TierFlyover;
    lines: readonly Change[];
    /** The level it leads into. */
    code: number;
    shot: number;
    /** The search demo: the bearing it swings around, and seconds into the swing. */
    searchFrom: number;
    swing: number;
  } | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly tiles: VisibilityOverlay,
  ) {}

  /** The level code it leads into, while playing. */
  get code(): number | null {
    return this.state?.code ?? null;
  }

  /** Starts flying over `world` (on screen, level `code`), with the lines of tier `tier`. */
  start(
    world: World,
    tier: number,
    code: number,
    island: { center: THREE.Vector3; radius: number },
    camera: THREE.PerspectiveCamera,
    reducedMotion: boolean,
  ): void {
    const lines = tierChanges(tier);
    const shots = lines.map((l) => flyoverShot(world, l.focus, readingTime(l.text)));
    this.state = { cam: new TierFlyover(shots, island, camera, reducedMotion), lines, code, shot: -1, searchFrom: 0, swing: 0 };
    document.body.classList.add('flyover');
  }

  /** Hides it (its level is about to start). */
  stop(): void {
    this.state = null;
    this.tiles.mesh.visible = false;
    this.el.style.display = 'none';
    document.body.classList.remove('flyover');
  }

  /** One frame: the camera, the beams sweeping, the caption for the shot on screen. True when it is over. */
  update(dt: number, world: World, camera: THREE.PerspectiveCamera): boolean {
    const f = this.state;
    if (!f) return true;
    f.cam.update(dt, camera);
    const searching = f.shot >= 0 && f.lines[f.shot]?.demo === 'search';
    for (const lamp of world.lamps) {
      if (!lampOn(world, lamp)) continue;
      if (searching && lamp.source.kind === 'keeper') {
        // Acting out the hunt: to and fro over the arc, at the beam's tracking speed.
        f.swing += dt;
        const sweep = (2 * SEARCH.arc) / BEAM.trackSpeed;
        lamp.yaw = f.searchFrom + SEARCH.arc * Math.sin((Math.PI * f.swing) / sweep);
      } else sweepLamp(world, lamp, dt);
    }
    if (f.cam.done) return true;
    const i = f.cam.shot;
    if (i === f.shot) return false;
    f.shot = i;
    const line = f.lines[i];
    if (line.demo === 'search') {
      f.searchFrom = keeperLamp(world).yaw;
      f.swing = 0;
    }
    const shot = f.cam.shots[i] as LitShot;
    this.tiles.mesh.visible = !!shot.tiles;
    if (shot.tiles) this.tiles.update(world.terrain, shot.tiles);
    const dots = f.lines.map((_, j) => html`<i class="${j === i ? 'on' : ''}"></i>`);
    setHtml(
      this.el,
      html`<small>${i === 0 ? 'next tier' : f.lines[0].title}</small><b>${line.title}</b><p>${line.text}</p>
        <div class="foot"><span class="dots">${dots}</span><span>[Enter] start the level</span></div>`,
    );
    this.el.style.display = 'block';
    return false;
  }
}
