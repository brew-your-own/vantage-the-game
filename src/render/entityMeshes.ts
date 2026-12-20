import * as THREE from 'three';
import { HUSK_HEIGHT, SHARD_HEIGHT, SPIRE_GROW_TIME, SPIRE_STEP } from '../core/constants';
import { hash2 } from '../core/rng';
import { cellTop } from '../core/surface';
import { wobble } from './access';
import { isMossGeometry, mossLookFor, mossShape } from './crystalMoss';
import { isSpireGeometry, slabsFor, spireShape } from './crystalSpire';
import { ENERGY, type Entity, type EntityKind, type SeedEntity, type World, entityHeight, isSupport } from '../core/world';
import type { MossTint } from './palettes';
import type { WorldView } from './view';
import { perf } from '../dev/perf';
import { context2d } from '../ui/dom';

const mat = (color: number, emissive = 0x000000) => new THREE.MeshLambertMaterial({ color, emissive, flatShading: true });

const MATERIALS: Record<Exclude<EntityKind, 'moss' | 'shard'>, THREE.Material> = {
  husk: mat(0xb9a6e0, 0x1a1030),
  seed: mat(0xffa040, 0x3a1800),
};

/**
 * A Shard: a block of clear blue crystal, hexagonal like the tiles, with chamfered top edges
 * and a flat top (Shards stack), lit faintly from a core inside. Mostly opaque, since it
 * blocks sight like a solid.
 */
const SHARD_SHELL = new THREE.MeshLambertMaterial({
  color: 0x8fe4f4,
  emissive: 0x16526a,
  flatShading: true,
  transparent: true,
  opacity: 0.75,
  depthWrite: false,
});
const SHARD_CORE = new THREE.MeshBasicMaterial({ color: 0x5fd6ee });

function shardGeometry(): THREE.BufferGeometry {
  const h = SHARD_HEIGHT * 0.96;
  const P = (x: number, y: number) => new THREE.Vector2(x, y);
  const g = new THREE.LatheGeometry([P(0, 0), P(0.41, 0), P(0.44, h * 0.12), P(0.43, h * 0.8), P(0.34, h), P(0, h)], 6);
  g.rotateY(Math.PI / 6);
  return g;
}

/** The Shard's inner glow: a thin crystal suspended in the block. */
const SHARD_CORE_GEOMETRY = (() => {
  const h = SHARD_HEIGHT * 0.96;
  const g = new THREE.CylinderGeometry(0.09, 0.13, h * 0.7, 6);
  g.rotateY(Math.PI / 6);
  g.translate(0, h / 2, 0);
  return g;
})();

function shardGroup(id: number): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(SHARD_CORE_GEOMETRY, SHARD_CORE);
  core.rotation.y = hash2(id, 0, 71) * Math.PI;
  g.add(core, new THREE.Mesh(SHARD_GEOMETRY, SHARD_SHELL));
  return g;
}

function huskGroup(): THREE.Group {
  // A tall, faceless figure: tapered body plus a floating head.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, HUSK_HEIGHT * 0.72, 5), MATERIALS.husk);
  body.position.y = (HUSK_HEIGHT * 0.72) / 2;
  const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.17), MATERIALS.husk);
  head.position.y = HUSK_HEIGHT * 0.86;
  const g = new THREE.Group();
  g.add(body, head);
  return g;
}

/** A soft round glow (white; tinted by the material colour), for moss halos and pools. */
const GLOW_TEXTURE = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = context2d(c);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glowMaterial = { map: GLOW_TEXTURE, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false };
const MOTE_GEOMETRY = new THREE.OctahedronGeometry(1);
const MOTE_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xe8ff9a });
const MOTE_HALO = new THREE.SpriteMaterial({ ...glowMaterial, color: 0xd0ff70, opacity: 0.55 });
const POOL_GEOMETRY = (() => {
  const g = new THREE.PlaneGeometry(0.9, 0.9);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.01, 0);
  return g;
})();
const POOL_MATERIAL = new THREE.MeshBasicMaterial({ ...glowMaterial, color: 0xb8ff60, opacity: 0.35 });

/** Moss crystal: lit from inside, partly see-through; its core and motes glow through it. */
const MOSS_SHELL = new THREE.MeshLambertMaterial({
  color: 0xd8ff9a,
  emissive: 0x2c520c,
  flatShading: true,
  transparent: true,
  opacity: 0.5,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const MOSS_CORE = new THREE.MeshBasicMaterial({ color: 0xe8ff9a });

/** The usual moss colours, restored by `applyMossTint` on palettes without a tint of their own. */
const MOSS_DEFAULT: MossTint = { shell: 0xd8ff9a, emissive: 0x2c520c, opacity: 0.5, core: 0xe8ff9a, pool: 0xb8ff60 };

/**
 * Recolours every moss for the level's palette. On pale land (tundra) the lime glow would
 * vanish, so the crystal turns deeper and denser and its pool becomes a soft shadow.
 */
export function applyMossTint(tint: MossTint | undefined): void {
  const t = tint ?? MOSS_DEFAULT;
  MOSS_SHELL.color.setHex(t.shell);
  MOSS_SHELL.emissive.setHex(t.emissive);
  MOSS_SHELL.opacity = t.opacity;
  MOSS_CORE.color.setHex(t.core);
  MOTE_MATERIAL.color.setHex(t.core);
  POOL_MATERIAL.color.setHex(t.pool);
  POOL_MATERIAL.blending = tint ? THREE.NormalBlending : THREE.AdditiveBlending;
  POOL_MATERIAL.opacity = tint ? 0.55 : 0.35;
  POOL_MATERIAL.needsUpdate = true;
}

/** A hovering mote of moss: bobs gently (see EntityView.animate). */
interface Mote {
  obj: THREE.Object3D;
  base: number;
  bob: number;
  phase: number;
}

/** Moss: a small crystal tree over a faint pool of glow, its look picked from the entity id. */
function mossGroup(id: number, motes: Mote[]): THREE.Group {
  const look = mossLookFor(id);
  const shape = mossShape(look.variant, look.shape);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(POOL_GEOMETRY, POOL_MATERIAL));
  const tree = new THREE.Group();
  tree.rotation.y = look.turn;
  tree.add(new THREE.Mesh(shape.core, MOSS_CORE), new THREE.Mesh(shape.shell, MOSS_SHELL));
  shape.beads.forEach((b, i) => {
    const o = new THREE.Group();
    if (b.size) {
      const mote = new THREE.Mesh(MOTE_GEOMETRY, MOTE_MATERIAL);
      mote.scale.setScalar(b.size);
      o.add(mote);
    }
    const halo = new THREE.Sprite(MOTE_HALO);
    halo.scale.setScalar(b.halo);
    o.add(halo);
    o.position.copy(b.pos);
    motes.push({ obj: o, base: b.pos.y, bob: b.bob, phase: hash2(id, i, 23) * Math.PI * 2 });
    tree.add(o);
  });
  g.add(tree);
  return g;
}

function seedMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), MATERIALS.seed);
  m.scale.y = 1.35;
  m.position.y = 0.22;
  return m;
}

/**
 * Spire crystal: amber, like the Seed it grows from, partly see-through and lit from inside
 * by a spine brighter than the bloom threshold, so it reads as glass lit within.
 */
const SPIRE_SHELL = new THREE.MeshLambertMaterial({
  color: 0xffc27a,
  emissive: 0x5a2a08,
  flatShading: true,
  transparent: true,
  opacity: 0.62,
  depthWrite: false,
  side: THREE.DoubleSide,
});
const SPIRE_CORE = new THREE.MeshBasicMaterial();
SPIRE_CORE.color.setRGB(1.7, 0.85, 0.25);
const SPIRE_HALO = new THREE.SpriteMaterial({ ...glowMaterial, color: 0xffb050, opacity: 0.5 });

interface SpireView {
  entity: SeedEntity;
  shell: THREE.Mesh;
  core: THREE.Mesh;
  halo: THREE.Sprite;
  slabs: number;
}

/** A Spire: a twisted crystal column with a soft light on top. Its height is set by EntityView.animate. */
function spireView(entity: SeedEntity): { group: THREE.Group; view: SpireView } {
  const shape = spireShape(1);
  const shell = new THREE.Mesh(shape.shell, SPIRE_SHELL);
  const core = new THREE.Mesh(shape.core, SPIRE_CORE);
  const halo = new THREE.Sprite(SPIRE_HALO);
  halo.scale.setScalar(0.55);
  const group = new THREE.Group();
  group.add(core, shell, halo);
  // Each Spire turned its own way, so neighbours don't spiral in step.
  group.rotation.y = hash2(entity.id, 0, 41) * Math.PI * 2;
  return { group, view: { entity, shell, core, halo, slabs: 0 } };
}

/** Current visual height of a Spire, including progress on the level it is growing. */
function spireVisualHeight(e: SeedEntity): number {
  const growing = e.grow ? 1 - e.grow / SPIRE_GROW_TIME : 0;
  return (e.level + growing) * SPIRE_STEP;
}

const SHARD_GEOMETRY = shardGeometry();

function objectFor(e: Entity, motes: Mote[]): THREE.Object3D {
  switch (e.kind) {
    case 'shard':
      return shardGroup(e.id);
    case 'husk': {
      // A Husk the beam is draining wastes away: thinner as its energy goes (same height,
      // since it still blocks sight as tall as before).
      const g = huskGroup();
      const left = 1 - e.drained / ENERGY.husk;
      g.scale.set(0.35 + 0.65 * left, 1, 0.35 + 0.65 * left);
      return g;
    }
    case 'moss':
      return mossGroup(e.id, motes);
    case 'seed':
      return seedMesh(); // replaced by a Spire in EntityView once fed
  }
}

/**
 * What an entity's scene object shows: when this changes the object is built again (a Seed
 * turning Spire, a Husk drained thinner); otherwise it is kept and only moved.
 */
function lookOf(e: Entity): string {
  if (e.kind === 'seed') return e.level > 0 || e.grow > 0 ? 'spire' : 'seed';
  if (e.kind === 'husk') return `husk ${e.drained}`;
  return e.kind;
}

/** An entity's scene object, with the parts EntityView.animate moves. */
interface Item {
  obj: THREE.Object3D;
  look: string;
  motes: Mote[];
  spire: SpireView | null;
}

/**
 * Scene objects for every entity in the world. Kept in step with it by `rebuild`, which
 * builds objects only for new entities (or ones whose look changed) and removes the gone.
 */
export class EntityView implements WorldView {
  readonly name = 'entities';
  readonly group = new THREE.Group();
  /** Object for the player's current body, hidden in first person. */
  playerBody: THREE.Object3D | null = null;
  /** Scene objects by entity id, for the world last shown. */
  private readonly items = new Map<number, Item>();
  private world: World | null = null;
  private lastTime = 0;

  build(world: World): void {
    this.refresh(world);
  }

  /** Brings the scene in line with the world: new objects built, gone ones removed, the rest moved. */
  refresh(world: World): void {
    // Another world (a new level): its ids mean other entities.
    if (world !== this.world) {
      this.dispose();
      this.world = world;
    }
    const seen = new Set<number>();
    this.playerBody = null;
    world.stacks.forEach((stack, cell) => {
      const base = cellTop(world.terrain, cell);
      let y = base.y;
      stack.forEach((e, i) => {
        seen.add(e.id);
        const look = lookOf(e);
        let item = this.items.get(e.id);
        if (item && item.look !== look) {
          this.remove(e.id, item);
          item = undefined;
        }
        if (!item) {
          item = buildItem(e, look);
          this.items.set(e.id, item);
          this.group.add(item.obj);
          perf.count('entity objects built');
        }
        item.obj.position.set(base.x, y, base.z);
        item.obj.visible = true;
        if (isSupport(e)) y += entityHeight(e);
        // Hide our own Husk in first person (a Spire under us stays visible).
        if (cell === world.player.cell && i === stack.length - 1 && e.kind === 'husk') this.playerBody = item.obj;
      });
    });
    for (const [id, item] of this.items) if (!seen.has(id)) this.remove(id, item);
    this.update(world, this.lastTime);
  }

  /** Per-frame updates: Spires grow a slab at a time between simulation steps; moss motes bob. */
  update(_world: World, time: number): void {
    this.lastTime = time;
    for (const item of this.items.values()) {
      for (const m of item.motes) {
        m.obj.position.y = m.base + wobble(m.bob * Math.sin(time * 1.6 + m.phase));
        m.obj.rotation.y = wobble(time * 1.5 + m.phase);
      }
      const s = item.spire;
      if (!s) continue;
      const slabs = slabsFor(spireVisualHeight(s.entity));
      if (slabs === s.slabs) continue;
      const shape = spireShape(slabs);
      s.slabs = slabs;
      s.shell.geometry = shape.shell;
      s.core.geometry = shape.core;
      s.halo.position.y = shape.height + 0.12;
    }
  }

  private remove(id: number, item: Item): void {
    disposeNonShared(item.obj);
    this.group.remove(item.obj);
    this.items.delete(id);
  }

  dispose(): void {
    for (const item of this.items.values()) disposeNonShared(item.obj);
    this.group.clear();
    this.items.clear();
    this.world = null;
  }
}

function buildItem(e: Entity, look: string): Item {
  if (e.kind === 'seed' && look === 'spire') {
    const spire = spireView(e);
    return { obj: spire.group, look, motes: [], spire: spire.view };
  }
  const motes: Mote[] = [];
  return { obj: objectFor(e, motes), look, motes, spire: null };
}

function disposeNonShared(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const shared = [SHARD_GEOMETRY, SHARD_CORE_GEOMETRY, MOTE_GEOMETRY, POOL_GEOMETRY];
    if (o instanceof THREE.Mesh && !shared.includes(o.geometry) && !isMossGeometry(o.geometry) && !isSpireGeometry(o.geometry))
      o.geometry.dispose();
  });
}
