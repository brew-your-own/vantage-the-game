import { SCATTER_COST, inRelayReach } from '../core/actions';
import { RELAY_ENERGY, SPIRE_FEED_COST } from '../core/constants';
import { beamEta, lampEta, lampSeesBodyAt, playerLit, playerLitBy } from '../core/keeper';
import type { LevelSpec } from '../core/levels';
import { ENERGY, type World, entityEnergy, keeperDark, keeperLamp, lampParams, mothsOn, relayAt, topOf } from '../core/world';
import type { GameAction } from '../input/keymap';
import { wobble } from '../render/access';

/** What the view is aimed at: a tile, and whether the Wisp can act on it. */
export interface Target {
  cell: number;
  canAct: boolean;
}

/** What the HUD shows, read fresh every frame. */
export interface HudState {
  world: World;
  spec: LevelSpec;
  target: Target | null;
  mode: 'first-person' | 'orbit';
  /** The mouse is captured for looking around. */
  lookLocked: boolean;
  /** The key bound to an action, as shown (e.g. "H"). */
  key: (action: GameAction) => string;
  /** "level 3/50 · code 123", "tutorial"… */
  levelLabel: string;
  muted: boolean;
}

export interface HudElements {
  hud: HTMLElement;
  energy: HTMLElement;
  relays: HTMLElement;
  beam: HTMLElement;
  lit: HTMLElement;
}

export const clockText = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Beam hum loudness: rises as a beam approaches, full when lit; silent when `quiet` (menus, pause). */
export function beamHum(world: World, quiet: boolean): number {
  if (world.status !== 'playing' || quiet || keeperDark(world)) return 0;
  if (playerLit(world)) return 1;
  const eta = beamEta(world);
  return eta !== null && eta < 8 ? 0.35 * (1 - eta / 8) : 0;
}

/** What a tile holds, for the target line. */
export function describeTarget(world: World, cell: number): string {
  if (cell === world.keeper.cell) {
    return keeperDark(world) ? 'the summit · R to take it' : 'the Keeper · drain its Relays first';
  }
  const relay = relayAt(world, cell);
  if (relay && mothsOn(world, cell).length === 0) {
    if (relay.drained) return 'a drained Relay';
    const how = inRelayReach(world, cell) ? 'H from higher up' : `get within ${world.rules.relayReach} tiles to drain it`;
    return `a Relay (worth ${RELAY_ENERGY}) · ${how}`;
  }
  const moths = mothsOn(world, cell);
  if (moths.length > 0) {
    const e = moths.reduce((a, m) => Math.max(a, m.energy), 0);
    return `moth${moths.length > 1 ? ` ×${moths.length}` : ''} (worth ${e}) · H to swat`;
  }
  const stack = world.stacks[cell];
  const top = topOf(world, cell);
  if (!top) return 'empty tile';
  const shards = stack.filter((e) => e.kind === 'shard').length;
  const parts = [];
  if (shards) parts.push(`${shards} shard${shards > 1 ? 's' : ''}`);
  if (top.kind === 'seed') {
    const level = top.level;
    parts.push(level === 0 && !top.grow ? 'seed · F to feed' : `spire L${level}${top.grow ? ' (growing)' : ''}`);
  } else if (top.kind !== 'shard') {
    parts.push(top.kind);
  }
  return `${parts.join(' + ')} (top worth ${entityEnergy(top)})`;
}

/**
 * The heads-up display during a level: energy (with its star goal), Relays and time, the
 * beam line, the red glow when lit, and the target and key lines at the bottom.
 */
export class Hud {
  /** Harvested energy still flying in as motes: the energy count adds it as it lands. */
  pendingEnergy = 0;

  constructor(private readonly el: HudElements) {}

  /** The energy count, less what is still flying in, with the energy star's goal. */
  energy(world: World, goal: number | null): void {
    const e = Math.max(0, world.player.energy - this.pendingEnergy);
    const pips = '▮'.repeat(Math.min(e, 40)) + (e > 40 ? '+' : '');
    const star =
      goal === null
        ? ''
        : ` <span class="goal ${e >= goal ? 'met' : ''}" title="hold this much at the summit for the energy star">★ ${goal}</span>`;
    this.el.energy.innerHTML = `<b>ENERGY ${e}</b>${star} <span class="pips">${pips}</span>`;
  }

  /** A pulse on the energy count as energy lands. */
  pulse(): void {
    const el = this.el.energy;
    el.classList.remove('gain');
    void el.offsetWidth;
    el.classList.add('gain');
  }

  /** Every frame in a level: the Relays line, the beam line and glow, and the bottom lines. Returns the burn's heat (0–1). */
  frame(s: HudState): number {
    this.relays(s.world, s.spec);
    const heat = this.beam(s.world, s.key);
    this.lines(s);
    return heat;
  }

  private relays(world: World, spec: LevelSpec): void {
    const marks = world.relays.map((r) => (r.drained ? '◇' : '◆')).join('');
    const time = `${clockText(world.time)} / par ${clockText(spec.par)}`;
    this.el.relays.innerHTML = `RELAYS <span class="marks">${marks}</span> · ${time}`;
    this.el.relays.className = world.time > spec.par ? 'over' : '';
  }

  private beam(world: World, K: (a: GameAction) => string): number {
    const { beam: beamEl, lit: litEl } = this.el;
    if (world.status !== 'playing') {
      beamEl.textContent = '';
      litEl.style.opacity = '0';
      return 0;
    }
    if (keeperDark(world)) {
      litEl.style.opacity = '0';
      beamEl.textContent = 'the Keeper is dark · take the summit';
      beamEl.className = 'safe';
      return 0;
    }
    const lit = playerLit(world);
    // The burn shows more the less energy is left.
    const weak = Math.max(0, Math.min(1, 1 - world.player.energy / 10));
    litEl.style.opacity = lit ? String(0.5 + 0.35 * weak + wobble(0.15 * Math.sin(world.time * 8))) : '0';
    // The beam that will reach the Wisp first (the Keeper's, or a Relay's), and when.
    let next = keeperLamp(world);
    let eta: number | null = null;
    for (const lamp of world.lamps) {
      const e = lampEta(world, lamp);
      if (e !== null && (eta === null || e < eta)) [next, eta] = [lamp, e];
    }
    const relayBeam = next.source.kind === 'relay';
    const sweep = (2 * Math.PI) / lampParams(world, next).speed;
    const hunts = world.rules.searchTime > 0;
    const keeper = keeperLamp(world);
    if (lit && playerLitBy(world, keeper)) {
      beamEl.textContent = hunts
        ? `THE BEAM HOLDS YOU · it will search where it lost you: get into cover, or ${K('scatter')} to scatter`
        : `THE BEAM HOLDS YOU · get out of it: transfer past its edge or into cover, or ${K('scatter')} to scatter`;
      beamEl.className = 'lit';
    } else if (lit) {
      const holder = world.lamps.find((l) => l.source.kind === 'relay' && l.holds && playerLitBy(world, l));
      beamEl.textContent = holder
        ? 'A RELAY’S BEAM HOLDS YOU · get out of its reach or into cover'
        : 'A RELAY’S BEAM IS ON YOU · it drains as it sweeps past: get out of its reach or into cover';
      beamEl.className = 'lit';
    } else if (keeper.search && lampSeesBodyAt(world, keeper, world.player.cell)) {
      beamEl.textContent = 'THE KEEPER IS SEARCHING FOR YOU · it can see you here: get into cover';
      beamEl.className = 'warn';
    } else if (keeper.search) {
      beamEl.textContent = 'the Keeper searches where it lost you · stay in cover';
      beamEl.className = 'safe';
    } else if (eta !== null && eta < 8) {
      beamEl.textContent = `${relayBeam ? 'Relay beam' : 'beam'} in ${eta.toFixed(1)}s`;
      beamEl.className = 'warn';
    } else if (eta === null) {
      beamEl.textContent = world.lamps.length > 1 ? 'hidden from every beam' : 'hidden from the Keeper';
      beamEl.className = 'safe';
    } else {
      const whose = relayBeam ? 'a Relay’s sight · its beam' : 'the Keeper’s sight · beam';
      beamEl.textContent = `in ${whose} in ${Math.round(eta)}s / ${Math.round(sweep)}s`;
      beamEl.className = '';
    }
    return lit ? 0.45 + 0.55 * weak : 0;
  }

  private lines(s: HudState): void {
    const { world, target, mode, key: K } = s;
    const lines: string[] = [];
    if (target) {
      const { q, r } = world.terrain.grid.cells[target.cell];
      lines.push(
        `(${q},${r}) level ${world.terrain.heights[target.cell]} · ${describeTarget(world, target.cell)}` +
          (target.canAct ? '' : ' · out of sight'),
      );
    } else {
      lines.push(mode === 'first-person' ? 'no target' : 'orbit view');
    }
    lines.push(
      mode === 'first-person' && !s.lookLocked
        ? 'click to look around (Esc releases) · arrows also turn'
        : `click/${K('harvest')} harvest · ${K('shard')} shard(${ENERGY.shard}) ${K('husk')} husk(${ENERGY.husk}) ` +
            `${K('seed')} seed(${ENERGY.seed}) ${K('feed')} feed(${SPIRE_FEED_COST}) · ${K('transfer')} transfer · ` +
            `${K('scatter')} scatter(${SCATTER_COST})`,
    );
    lines.push(
      `${s.levelLabel} · ${K('yourView')} your view · ${K('keeperSight')} Keeper's sight · ${K('orbit')} orbit · ` +
        `${K('pause')} pause · ${K('mute')} sound ${s.muted ? 'off' : 'on'} · M menu`,
    );
    this.el.hud.innerText = lines.join('\n');
  }
}
