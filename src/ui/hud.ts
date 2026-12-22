import { SCATTER_COST, inRelayReach } from '../core/actions';
import { RELAY_ENERGY, SPIRE_FEED_COST } from '../core/constants';
import type { BeamReport } from '../core/keeper';
import type { LevelSpec } from '../core/levels';
import { ENERGY, type World, entityEnergy, keeperDark, keeperLamp, lampParams, mothsOn, relayAt, topOf } from '../core/world';
import type { GameAction } from '../input/keymap';
import { wobble } from '../render/access';
import { html, setHtml } from './html';

/** What the view is aimed at: a tile, and whether the Wisp can act on it. */
export interface Target {
  cell: number;
  canAct: boolean;
}

/** What the HUD shows, read fresh every frame. */
export interface HudState {
  world: World;
  /** The beams, as of the last step or action (beamReport). */
  beams: BeamReport;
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
export function beamHum(world: World, beams: BeamReport, quiet: boolean): number {
  if (world.status !== 'playing' || quiet || keeperDark(world)) return 0;
  if (beams.lit) return 1;
  const { eta } = beams;
  return eta !== null && eta < 8 ? 0.35 * (1 - eta / 8) : 0;
}

/** What a tile holds, for the target line. `K` gives the key bound to an action, as shown. */
export function describeTarget(world: World, cell: number, K: (a: GameAction) => string): string {
  if (cell === world.keeper.cell) {
    return keeperDark(world) ? `the summit · ${K('transfer')} to take it` : 'the Keeper · drain its Relays first';
  }
  const relay = relayAt(world, cell);
  if (relay && mothsOn(world, cell).length === 0) {
    if (relay.drained) return 'a drained Relay';
    const how = inRelayReach(world, cell) ? `${K('harvest')} from higher up` : `get within ${world.rules.relayReach} tiles to drain it`;
    return `a Relay (worth ${RELAY_ENERGY}) · ${how}`;
  }
  const moths = mothsOn(world, cell);
  if (moths.length > 0) {
    const e = moths.reduce((a, m) => Math.max(a, m.energy), 0);
    return `moth${moths.length > 1 ? ` ×${moths.length}` : ''} (worth ${e}) · ${K('harvest')} to swat`;
  }
  const stack = world.stacks[cell];
  const top = topOf(world, cell);
  if (!top) return 'empty tile';
  const shards = stack.filter((e) => e.kind === 'shard').length;
  const parts = [];
  if (shards) parts.push(`${shards} shard${shards > 1 ? 's' : ''}`);
  if (top.kind === 'seed') {
    const level = top.level;
    parts.push(level === 0 && !top.grow ? `seed · ${K('feed')} to feed` : `spire L${level}${top.grow ? ' (growing)' : ''}`);
  } else if (top.kind !== 'shard') {
    parts.push(top.kind);
  }
  return `${parts.join(' + ')} (top worth ${entityEnergy(top)})`;
}

/** How the beam line reads: lit (red), warn (amber), safe (green), or plain. */
export type BeamTone = 'lit' | 'warn' | 'safe' | '';

/** The beam line, and what the screen does with it. */
export interface BeamLine {
  text: string;
  tone: BeamTone;
  /** Opacity of the red glow at the screen's edges (0: none). */
  glow: number;
  /** The burn's heat shimmer, 0 to 1. */
  heat: number;
}

/**
 * What the beam line says: which beam is on the Wisp or coming, and what to do about it. The
 * glow and heat grow as energy runs low. `K` gives the key bound to an action, as shown.
 */
export function beamLine(world: World, beams: BeamReport, K: (a: GameAction) => string): BeamLine {
  if (world.status !== 'playing') return { text: '', tone: '', glow: 0, heat: 0 };
  if (keeperDark(world)) return { text: 'the Keeper is dark · take the summit', tone: 'safe', glow: 0, heat: 0 };
  const { lit, eta } = beams;
  // The burn shows more the less energy is left.
  const weak = Math.max(0, Math.min(1, 1 - world.player.energy / 10));
  const glow = lit ? 0.5 + 0.35 * weak + wobble(0.15 * Math.sin(world.time * 8)) : 0;
  const heat = lit ? 0.45 + 0.55 * weak : 0;
  const say = (text: string, tone: BeamTone): BeamLine => ({ text, tone, glow, heat });
  // The beam that will reach the Wisp first (the Keeper's, or a Relay's), and when.
  const next = world.lamps[beams.next];
  const relayBeam = next.source.kind === 'relay';
  const sweep = (2 * Math.PI) / lampParams(world, next).speed;
  const hunts = world.rules.searchTime > 0;
  const keeper = keeperLamp(world);
  if (lit && beams.keeperLit) {
    return say(
      hunts
        ? `THE BEAM HOLDS YOU · it will search where it lost you: get into cover, or ${K('scatter')} to scatter`
        : `THE BEAM HOLDS YOU · get out of it: transfer past its edge or into cover, or ${K('scatter')} to scatter`,
      'lit',
    );
  }
  if (lit) {
    return say(
      beams.relayHolds
        ? 'A RELAY’S BEAM HOLDS YOU · get out of its reach or into cover'
        : 'A RELAY’S BEAM IS ON YOU · it drains as it sweeps past: get out of its reach or into cover',
      'lit',
    );
  }
  if (keeper.search && beams.searchSees) return say('THE KEEPER IS SEARCHING FOR YOU · it can see you here: get into cover', 'warn');
  if (keeper.search) return say('the Keeper searches where it lost you · stay in cover', 'safe');
  if (eta !== null && eta < 8) return say(`${relayBeam ? 'Relay beam' : 'beam'} in ${eta.toFixed(1)}s`, 'warn');
  if (eta === null) return say(world.lamps.length > 1 ? 'hidden from every beam' : 'hidden from the Keeper', 'safe');
  const whose = relayBeam ? 'a Relay’s sight · its beam' : 'the Keeper’s sight · beam';
  return say(`in ${whose} in ${Math.round(eta)}s / ${Math.round(sweep)}s`, '');
}

/** The HUD's bottom lines: the target, the keys, and the level with the view keys. */
export function hudLines(s: HudState): string[] {
  const { world, target, mode, key: K } = s;
  const lines: string[] = [];
  if (target) {
    const { q, r } = world.terrain.grid.cells[target.cell];
    lines.push(
      `(${q},${r}) level ${world.terrain.heights[target.cell]} · ${describeTarget(world, target.cell, K)}` +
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
  return lines;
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
      goal !== null &&
      html` <span class="goal ${e >= goal ? 'met' : ''}" title="hold this much at the summit for the energy star">★ ${goal}</span>`;
    setHtml(this.el.energy, html`<b>ENERGY ${e}</b>${star} <span class="pips">${pips}</span>`);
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
    const heat = this.beam(s.world, s.beams, s.key);
    this.lines(s);
    return heat;
  }

  private relays(world: World, spec: LevelSpec): void {
    const marks = world.relays.map((r) => (r.drained ? '◇' : '◆')).join('');
    const time = `${clockText(world.time)} / par ${clockText(spec.par)}`;
    setHtml(this.el.relays, html`RELAYS <span class="marks">${marks}</span> · ${time}`);
    this.el.relays.className = world.time > spec.par ? 'over' : '';
  }

  private beam(world: World, beams: BeamReport, K: (a: GameAction) => string): number {
    const line = beamLine(world, beams, K);
    this.el.beam.textContent = line.text;
    this.el.beam.className = line.tone;
    this.el.lit.style.opacity = String(line.glow);
    return line.heat;
  }

  private lines(s: HudState): void {
    this.el.hud.textContent = hudLines(s).join('\n');
  }
}
