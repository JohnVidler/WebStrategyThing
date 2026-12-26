/**
 * The match drawn with the 3D models: ground, crystals, scenery, wreckage, units and buildings, by one `GfxScene` in
 * Pixi's own graphics context, into two textures that two Pixi sprites show. `ground` is everything; `standing` is only what is above the
 * ground, so that the renderer's flat layers (charge zones, tracks, links, headlights) can lie between the two.
 *
 * The renderer keeps its sprites as the state (position, rotation, visibility, turrets, gait); this reads them each frame.
 */
import { Cargo, Construction, CpuState, CpuStatus, Debris as DebrisComponent, Feature, FeatureKind, Health, Modules, Resource, Unit, type Terrain } from '@wst/engine';
import { ExternalSource, Sprite, Texture, type Application, type WebGLRenderer } from 'pixi.js';
import { debrisStage, DEBRIS_VARIANTS } from '../../debris';
import { SCENERY_VARIANTS } from '../../features';
import type { CableWorks } from '../../cableWorks';
import type { ClientState } from '../../state';
import { wreckGround, wreckHeight, wreckProgress, wreckRotation, type Wreck } from '../../wrecks';
import { Budget } from '../lod/budget';
import { Clusters, CLUSTER_BELOW, CLUSTER_PX } from '../lod/cluster';
import { LodUnits, pickLevel, type Level, type UnitState } from '../lod/pick';
import { buildSimpleModel } from '../lod/simple';
import { GfxScene, type GlowSpot, type Instance, type Mesh } from '../scene';
import { pixiHost } from '../shared';
import { addCrystalLayer, crystals, hall, ruin, shack, steamVent, tank, terrainDetail, TerrainLayer, type CrystalLayer, type TerrainDetail } from '../terrain';
import { wallTower, wallVariant } from '../units/buildings';
import { looseParts } from '../units/damage';
import { buildUnitModel, type UnitModel } from '../units/index';
import type { Wear } from '../units/kit';
import { builtOf, damageOf, Debris, headingOf, muzzleAt, TILT } from './pure';
import { CableLayer } from './cables';
import { oreHeap, scrapHeap } from './props';

/** What of the renderer's state the view reads. */
export interface MatchSource {
  readonly state: ClientState;
  readonly sprites: ReadonlyMap<number, Sprite>;
  readonly turrets: ReadonlyMap<number, readonly Sprite[]>;
  readonly turretMount: WeakMap<Sprite, { x: number; y: number }>;
  readonly dishes: ReadonlyMap<number, Sprite>;
  readonly rotors: ReadonlyMap<number, Sprite>;
  readonly gaits: ReadonlyMap<number, { readonly phase: number; readonly movedAt: number }>;
  readonly heaps: ReadonlyMap<number, { readonly level: number }>;
  readonly fieldStage: ReadonlyMap<number, number>;
  readonly wallMasks: ReadonlyMap<number, number>;
  readonly wrecks: readonly Wreck[];
  /** Sprite px per tile, for the turrets' recoil offsets. */
  readonly tex: number;
  tileX(e: number): number;
  tileY(e: number): number;
  powered(e: number): boolean;
  ownerColour(owner: number): number;
  /** How high a flier rides, 0 (landed or not flying) to 1 (at speed). */
  airLift(e: number): number;
}

/** What is remembered of a unit or building from frame to frame. */
interface Seen {
  blueprint: number;
  parts: readonly string[];
  team: number;
  wear: number;
  broken: number;
  x: number;
  y: number;
  /** How far above the ground its model stands (fliers), tiles. */
  up: number;
  height: number;
  frame: number;
  /** Walls: whether a straight run would have a tower here, and which clean look. */
  wallX: number;
  wallY: number;
}

/** How high above the ground a flier at full speed is drawn, tiles. */
const AIR = 0.5;
/** A drone's size. */
const DRONE = 0.7;
/** The least height the standing picture shows, tiles. */
const GROUND_SKIN = 0.02;
/** The least time between rebuilds of the ground, ms. */
const REBUILD_MS = 150;
/** The time a frame may spend building models, and terrain, ms. */
const MODEL_MS = 3;
const TERRAIN_MS = 6;
/** How far past the screen's edge something may stand and still show (height, shadow, glow), tiles. */
const MARGIN = 4;
/** The most throws that wait for their pieces to be built. */
const WAITING_THROWS = 24;
/** How often the player's designs are looked over for any to build ahead, ms. */
const PREPARE_MS = 1000;
const RESOURCE_STAGES = 8;
const FLYER_HURT = 0.6;

export class MatchView {
  /** Set by the renderer: with Reduce motion nothing is thrown. */
  still = false;
  readonly ground: Sprite;
  readonly standing: Sprite;
  /** Set when the graphics context is gone: the renderer goes back to its sprites. */
  get lost(): boolean {
    return this.scene.lost;
  }

  /** The scene's two textures as Pixi sees them; made with the first frame. */
  private readonly sources: (ExternalSource | undefined)[] = [undefined, undefined];
  private readonly camera = { x: 0, y: 0, ppt: 48, tilt: TILT };
  private level: Level | undefined;
  private detail: TerrainDetail = 'full';
  private scale = 48;
  private offX = 0;
  private offY = 0;

  /** Every model `lod` holds, and those that are turrets. */
  private readonly lodModels = new Set<number>();
  private readonly turretModels = new Set<number>();
  private readonly turretMeshes = new WeakSet<Mesh>();
  private lod: LodUnits;
  private readonly clusters = new Clusters();
  private readonly clustered: number[] = [];

  private terrain: Terrain | undefined;
  private seed = -1;
  private full: TerrainLayer | undefined;
  private coarse: TerrainLayer | undefined;
  private readonly terrainTime = new Budget(TERRAIN_MS);
  /** What the screen shows, with `MARGIN` round it, tiles. */
  private left = 0;
  private top = 0;
  private right = 0;
  private bottom = 0;
  /** When the player's own designs were last asked for ahead, ms. */
  private prepared = -Infinity;
  /** Throws whose pieces there was no time to build. */
  private readonly throws: { s: Seen; x: number; y: number; seed: number; some: number; broken: number; trim: boolean }[] = [];
  private crystalLayer: CrystalLayer | undefined;
  private field: { x: number[]; y: number[]; fill: number[] } | undefined;
  private fieldStale = false;
  private cableLayer: CableLayer | undefined;
  private cableWorks: CableWorks | undefined;

  /** Crystal, debris, scenery, loose piece and ore models, by a small key. */
  private readonly props = new Map<number, number>();
  private readonly loose = new Map<string, number[]>();
  private readonly debris = new Debris();
  private readonly seen = new Map<number, Seen>();
  private readonly crashes = new WeakMap<Wreck, Seen>();
  private frameNo = 0;
  private lastNow = 0;
  private now = 0;
  private readonly pose: UnitState = {};
  private readonly point = { x: 0, y: 0 };

  /** A view for `app`'s screen, or undefined where the scene cannot be made. `onLost` is called if it is taken away. */
  static create(app: Application, source: MatchSource, onLost: () => void): MatchView | undefined {
    const host = pixiHost(app.renderer);
    const scene = host && GfxScene.shared(host, { onLost, maxDensity: app.renderer.resolution });
    return scene ? new MatchView(app, source, scene) : undefined;
  }

  private constructor(private readonly app: Application, private readonly source: MatchSource, private readonly scene: GfxScene) {
    this.ground = new Sprite();
    this.standing = new Sprite();
    this.ground.visible = this.standing.visible = false;
    this.lod = this.newLod();
  }

  /** Takes the sprites down and gives all the graphics memory back. */
  dispose(): void {
    for (const sprite of [this.ground, this.standing]) sprite.destroy();
    for (const source of this.sources) source?.destroy();
    this.sources.fill(undefined);
    this.scene.dispose();
  }

  private newLod(): LodUnits {
    const { scene, lodModels, turretModels, turretMeshes } = this;
    const marked = (model: UnitModel): UnitModel => {
      for (const p of model.pieces) if (p.kind === 'turret') turretMeshes.add(p.mesh);
      return model;
    };
    return new LodUnits(
      {
        add: (mesh, options) => {
          const id = scene.add(mesh, options);
          lodModels.add(id);
          if (turretMeshes.has(mesh)) turretModels.add(id);
          return id;
        },
        remove: (id) => {
          lodModels.delete(id);
          turretModels.delete(id);
          scene.remove(id);
        },
      },
      {
        full: (parts: readonly string[], wear?: Wear) => marked(buildUnitModel(parts, wear)),
        simple: (parts: readonly string[], wreck?: boolean, broken?: number) => marked(buildSimpleModel(parts, wreck, broken)),
        budget: new Budget(MODEL_MS),
      },
    );
  }

  /** Forgets everything and gives the graphics memory back: a new match or a new map. */
  reset(): void {
    this.dropTerrain();
    for (const id of this.lodModels) this.scene.remove(id);
    this.lodModels.clear();
    this.turretModels.clear();
    this.lod = this.newLod();
    for (const id of this.props.values()) this.scene.remove(id);
    this.props.clear();
    for (const ids of this.loose.values()) for (const id of ids) this.scene.remove(id);
    this.loose.clear();
    this.debris.clear();
    this.throws.length = 0;
    this.prepared = -Infinity;
    this.cableLayer?.remove();
    this.cableLayer = undefined;
    this.seen.clear();
    this.field = undefined;
    this.level = undefined;
  }

  private dropTerrain(): void {
    this.full?.remove();
    this.coarse?.remove();
    this.crystalLayer?.remove();
    this.full = this.coarse = undefined;
    this.crystalLayer = undefined;
    this.terrain = undefined;
  }

  /** The crystals of the map have changed (where, and how full each is). */
  crystals(x: number[], y: number[], fill: number[]): void {
    this.field = { x, y, fill };
    this.fieldStale = true;
  }

  /** The power links' cables, as far as they are laid: looked at each frame. */
  cables(works: CableWorks): void {
    this.cableWorks = works;
  }

  /** Whether units are icons at this zoom. Asking before `draw` gives what that frame will use. */
  iconic(scale: number): boolean {
    this.level = pickLevel(scale, this.level);
    return this.level === 'icon';
  }

  /** Whether `heightOf` is the true height yet. */
  heightKnown(parts: readonly string[]): boolean {
    return this.lod.measured(parts);
  }

  /** How high a design's model stands, tiles. */
  heightOf(parts: readonly string[]): number {
    return this.lod.anchors(parts).height;
  }

  // --- what the renderer's effects need ----------------------------------------

  /** How far up the screen, in px, to draw something that belongs `share` of the way up the unit. 0 where it is an icon. */
  lift(e: number, share = 1): number {
    const s = this.seen.get(e);
    if (!s || this.level === 'icon') return 0;
    return (s.height * share + s.up) * TILT * this.scale;
  }

  /** The screen point of the end of the unit's gun, into `out`; false if it has no model on screen. */
  muzzle(e: number, out: { x: number; y: number }): boolean {
    const s = this.seen.get(e);
    if (!s || this.level === 'icon' || s.frame !== this.frameNo) return false;
    const sprite = this.source.sprites.get(e);
    if (!sprite) return false;
    const anchors = this.lod.anchors(s.parts);
    const structure = this.source.state.isStructure(e);
    const heading = structure ? 0 : headingOf(sprite.rotation);
    const small = this.source.state.isDrone(e) ? DRONE : 1;
    muzzleAt(anchors, 0, 0, heading, this.aim(sprite, this.source.turrets.get(e)?.[0], structure), this.point);
    out.x = this.offX + (s.x + this.point.x * small) * this.scale;
    out.y = this.offY + (s.y + this.point.y * small - (anchors.muzzle * small + s.up) * TILT) * this.scale;
    return true;
  }

  /** A unit or building is gone for good, seen dying: its pieces fly. */
  died(e: number): void {
    const s = this.seen.get(e);
    if (s && s.frame >= this.frameNo - 1) this.scatter(s, s.x, s.y, e, 0);
  }

  /** A shot-down flier's fall has begun: keeps what it looked like. */
  crashed(wreck: Wreck, e: number): void {
    const s = this.seen.get(e);
    if (s) this.crashes.set(wreck, { ...s });
  }

  /** Where a falling wreck came down (tiles). */
  landed(wreck: Wreck, x: number, y: number): void {
    const s = this.crashes.get(wreck);
    if (s) this.scatter(s, x, y, Math.floor(wreck.born), 0);
  }

  /** Throws `some` pieces of a design (0 for all of them). `broken` narrows them to what a broken module loses, `trim` to what is no module. */
  private scatter(s: Seen, x: number, y: number, seed: number, some: number, broken = 0, trim = false): void {
    const key = `${s.blueprint},${seed & 3},${broken},${trim}`;
    let ids = this.loose.get(key);
    if (!ids) {
      const { budget } = this.lod;
      if (!budget.affords()) {
        if (this.throws.length < WAITING_THROWS) this.throws.push({ s, x, y, seed, some, broken, trim });
        return;
      }
      this.loose.set(key, (ids = budget.run(() => looseParts(s.parts, seed & 3, broken, trim).map((m) => this.scene.add(m)))));
    }
    const n = some ? Math.min(some, ids.length) : ids.length;
    for (let i = 0; i < n; i++) this.debris.throw(ids[(i + seed) % ids.length], s.team, x, y, s.up + s.height * 0.6, this.now);
  }

  // --- the frame ----------------------------------------------------------------

  private prop(key: number, make: () => { mesh: Mesh; glows?: GlowSpot[] }): number {
    let id = this.props.get(key);
    if (id === undefined) {
      const of = make();
      this.props.set(key, (id = this.scene.add(of.mesh, { glows: of.glows, pattern: 0.6 })));
    }
    return id;
  }

  /** An instance from the pool, with nothing left over from its last use. */
  private put(model: number, x: number, y: number, z: number, heading: number, team: number, scale: number): Instance {
    const it = this.lod.place(model, x, y, z, heading, team, scale);
    it.built = undefined;
    it.top = undefined;
    it.seed = undefined;
    return it;
  }

  /** The layer to draw: the one for this zoom, or while that one is still being built the other, if it is whole. */
  private ensureTerrain(): TerrainLayer {
    const { terrain, seed } = this.source.state;
    if (terrain !== this.terrain || seed !== this.seed) {
      // A new map is a new match as far as anything remembered goes.
      if (this.terrain && (seed !== this.seed || terrain.width !== this.terrain.width || terrain.height !== this.terrain.height)) this.reset();
      else this.dropTerrain();
      this.terrain = terrain;
      this.seed = seed;
      this.fieldStale = !!this.field;
    }
    const coarse = this.detail === 'coarse';
    const layer = coarse ? (this.coarse ??= new TerrainLayer(this.scene, terrain, seed, 'coarse')) : (this.full ??= new TerrainLayer(this.scene, terrain, seed, 'full'));
    this.terrainTime.begin();
    // By `shape`, not `version`: that also moves with every building footprint, many times a second in a fight. While the
    // ground is being painted the old picture stands for a moment between rebuilds.
    if (terrain.shape !== layer.shape && (layer.shape < 0 || this.now - layer.read >= REBUILD_MS)) this.terrainTime.run(() => layer.refresh(this.now));
    layer.work(this.camera.x, this.camera.y, this.terrainTime);
    if (this.fieldStale && this.field) {
      this.crystalLayer ??= addCrystalLayer(this.scene, seed, (x, y) => terrain.isPassable(x, y));
      this.fieldStale = this.crystalLayer.update(this.field.x, this.field.y, this.field.fill, this.terrainTime);
    }
    const other = coarse ? this.full : this.coarse;
    return !layer.complete && other?.complete ? other : layer;
  }

  /**
   * Draws the frame and uploads it. The camera is the renderer's `scale`, `offX` and `offY`; `day` 0 (night) to 1. `flat`
   * says there is something to lie between the ground and what stands on it: without it one picture does for both.
   */
  draw(now: number, scale: number, offX: number, offY: number, day: number, time: number, flat: boolean): void {
    const { width, height } = this.app.screen;
    const { state } = this.source;
    if (this.scene.lost || width < 1 || height < 1 || state.terrain.width <= 1) {
      this.ground.visible = this.standing.visible = false;
      return;
    }
    const dt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = this.now = now;
    this.scale = scale;
    this.offX = offX;
    this.offY = offY;
    const camera = this.camera;
    camera.x = (width / 2 - offX) / scale;
    camera.y = (height / 2 - offY) / scale;
    camera.ppt = scale;
    this.level = pickLevel(scale, this.level);
    this.detail = terrainDetail(scale, this.detail);
    const ground = this.ensureTerrain();

    this.frameNo++;
    this.lod.begin(scale, TILT);
    const land = ground.instances;
    for (let i = 0; i < land.length; i++) this.put(land[i].model, land[i].x, land[i].y, 0, 0, 0, 1);
    const ore = this.crystalLayer?.instances;
    if (ore) for (let i = 0; i < ore.length; i++) this.put(ore[i].model, ore[i].x, ore[i].y, 0, 0, 0, 1);
    if (this.cableWorks) (this.cableLayer ??= new CableLayer(this.scene)).update(this.cableWorks);
    // Where units are icons the links are plain lines (`Renderer.drawLinks`): no cables or poles.
    const laid = this.level === 'icon' ? undefined : this.cableLayer?.items;
    if (laid) {
      for (let i = 0; i < laid.length; i++) {
        const { instance: c, owner } = laid[i];
        this.put(c.model, c.x, c.y, c.z, c.heading, this.source.ownerColour(owner), 1);
      }
    }
    this.entities();
    this.falling();
    this.buildAhead();
    this.debris.update(now, dt);
    for (let i = 0; i < this.debris.count; i++) {
      const p = this.debris.pieces[i];
      this.put(p.model, p.x, p.y, p.z, p.heading, p.team, 1);
    }

    const { instances, count } = this.lod;
    this.scene.draw(width, height, camera, instances, { count, day, time, additive: true, glows: !flat });
    this.show(this.ground, 0);
    this.standing.visible = false;
    if (flat) {
      this.scene.repaint({ day, time, additive: true, above: GROUND_SKIN, into: 1 });
      this.show(this.standing, 1);
    }
  }

  /** Puts the scene's picture `i` on `sprite`, over the whole screen. */
  private show(sprite: Sprite, i: number): void {
    const texture = this.scene.picture(i);
    if (!texture) return;
    const { pictureWidth: width, pictureHeight: height } = this.scene;
    let source = this.sources[i];
    if (!source) {
      source = this.sources[i] = new ExternalSource({ resource: texture, renderer: this.app.renderer as WebGLRenderer, width, height });
      sprite.texture = new Texture({ source, dynamic: true });
    } else if (source.resource !== texture) source.updateGPUTexture(texture, width, height);
    const screen = this.app.screen;
    // Row 0 of a framebuffer's texture is the bottom of the picture.
    sprite.scale.set(screen.width / width, -screen.height / height);
    sprite.position.set(0, screen.height);
    sprite.visible = true;
  }

  /** What there is time for once the frame's own models are built: pieces still to be thrown, then designs not yet seen. */
  private buildAhead(): void {
    while (this.throws.length && this.lod.budget.affords()) {
      const t = this.throws.shift()!;
      this.scatter(t.s, t.x, t.y, t.seed, t.some, t.broken, t.trim);
    }
    const { blueprints, myId } = this.source.state;
    // Looked over now and then: a design asked for before is not asked for again.
    if (this.now - this.prepared >= PREPARE_MS) {
      this.prepared = this.now;
      for (const bp of blueprints.ownedBy(myId)) this.lod.prepare(bp.parts);
    }
    this.lod.work();
  }

  private entities(): void {
    const { state, sprites } = this.source;
    const { world } = state;
    const unit = world.store(Unit);
    const resource = world.store(Resource);
    const scrap = world.store(DebrisComponent);
    const feature = world.store(Feature);
    const level = this.level!;
    const grouping = level === 'icon' && this.scale < CLUSTER_BELOW;
    if (grouping) {
      this.clusters.begin(this.scale);
      this.clustered.length = 0;
    }
    const { width, height } = this.app.screen;
    // Groups take in their whole square, so the edge is further out where there are any.
    const margin = grouping ? Math.max(MARGIN, (2 * CLUSTER_PX) / this.scale) : MARGIN;
    this.left = -this.offX / this.scale - margin;
    this.top = -this.offY / this.scale - margin;
    this.right = (width - this.offX) / this.scale + margin;
    this.bottom = (height - this.offY) / this.scale + margin;
    for (const [e, sprite] of sprites) {
      if (!sprite.visible) continue;
      const x = this.source.tileX(e), y = this.source.tileY(e);
      if (x < this.left || x > this.right || y < this.top || y > this.bottom) {
        // A flier out of sight may be shot down and fall into it: what it looked like is kept.
        if (!this.seen.has(e) && unit.has(e) && state.blueprints.get(unit.f.blueprint[e])?.stats.flying) this.remember(e, x, y);
        continue;
      }
      if (unit.has(e)) {
        if (grouping && !state.isStructure(e)) {
          const id = unit.f.blueprint[e];
          if (!state.blueprints.get(id)) continue;
          this.clusters.add(this.clustered.length, x, y, this.source.ownerColour(unit.f.owner[e]), id);
          this.clustered.push(e);
        } else this.unit(e, sprite, x, y, level);
      } else if (scrap.has(e)) {
        if (!resource.has(e)) continue;
        const stage = debrisStage(resource.f.amount[e], scrap.f.maximum[e]);
        if (stage < 0) continue;
        const variant = e % DEBRIS_VARIANTS;
        const key = 1000 + stage * 8 + variant;
        this.put(this.props.get(key) ?? this.prop(key, () => ({ mesh: scrapHeap(stage, variant) })), x, y, 0, 0, 0, 1);
      } else if (resource.has(e)) {
        const stage = this.source.fieldStage.get(e) ?? RESOURCE_STAGES - 1;
        if (stage < 0) continue;
        const variant = e % 6;
        const key = 2000 + stage * 8 + variant;
        this.put(this.props.get(key) ?? this.prop(key, () => crystals((stage + 1) / RESOURCE_STAGES, variant)), x, y, 0, 0, 0, 1);
      } else if (feature.has(e)) {
        const kind = feature.f.kind[e];
        const variant = kind === FeatureKind.Vent ? 0 : e % SCENERY_VARIANTS;
        const key = 3000 + kind * 8 + variant;
        const model = this.props.get(key) ?? this.prop(key, () =>
          kind === FeatureKind.Vent ? steamVent() : kind === FeatureKind.Shack ? shack(variant) : kind === FeatureKind.Tank ? tank(variant) : kind === FeatureKind.Hall ? hall(variant) : ruin(variant));
        this.put(model, x, y, 0, 0, 0, 1);
      }
    }
    if (!grouping) return;
    this.clusters.finish();
    for (let i = 0; i < this.clusters.count; i++) {
      const c = this.clusters.list[i];
      const e = this.clustered[c.lead];
      const sprite = sprites.get(e)!;
      if (c.count === 1) this.unit(e, sprite, c.x, c.y, level);
      else {
        const from = this.lod.count;
        this.lod.group(c.mixed ? undefined : state.blueprints.get(unit.f.blueprint[e])!.parts, c.x, c.y, headingOf(sprite.rotation), c.team, c.count);
        this.finish(from);
      }
    }
  }

  private finish(from: number): void {
    const list = this.lod.instances;
    for (let i = from; i < this.lod.count; i++) {
      const it = list[i];
      it.built = undefined;
      it.top = undefined;
      it.seed = undefined;
    }
  }

  /** Starts the record of a unit, undefined until its class is known. */
  private remember(e: number, x: number, y: number): Seen | undefined {
    const { state } = this.source;
    const unit = state.world.store(Unit);
    const blueprint = unit.f.blueprint[e];
    const bp = state.blueprints.get(blueprint);
    if (!bp) return undefined;
    const f = state.isStructure(e) ? state.footprint(e) : undefined;
    const modules = state.world.store(Modules);
    const s: Seen = { blueprint, parts: bp.parts, team: this.source.ownerColour(unit.f.owner[e]), wear: 0, broken: modules.has(e) ? modules.f.broken[e] : 0, x, y, up: bp.stats.flying ? this.source.airLift(e) * AIR : 0, height: this.lod.anchors(bp.parts).height, frame: -1, wallX: f?.x ?? 0, wallY: f?.y ?? 0 };
    this.seen.set(e, s);
    return s;
  }

  /** A turret's turn from its hull's heading. */
  private aim(sprite: Sprite, turret: Sprite | undefined, structure: boolean): number {
    // A building's model faces right, its sprite up.
    if (!turret) return 0;
    return structure ? headingOf(sprite.rotation + turret.rotation) : turret.rotation;
  }

  private unit(e: number, sprite: Sprite, x: number, y: number, level: Level): void {
    const { state } = this.source;
    const { world } = state;
    const unit = world.store(Unit);
    const blueprint = unit.f.blueprint[e];
    const bp = state.blueprints.get(blueprint);
    if (!bp) return; // class info not here yet
    const team = this.source.ownerColour(unit.f.owner[e]);
    const structure = state.isStructure(e);
    const health = world.store(Health);
    const sites = world.store(Construction);
    const site = sites.has(e);
    const damage = health.has(e) && !site ? damageOf(health.f.hp[e], bp.stats.hp) : 0;
    const modules = world.store(Modules);
    const broken = modules.has(e) ? modules.f.broken[e] : 0;
    const up = bp.stats.flying ? this.source.airLift(e) * AIR : 0;
    const powered = this.source.powered(e);

    let s = this.seen.get(e);
    if (!s || s.blueprint !== blueprint) s = this.remember(e, x, y)!;
    // Asked each time: the first answer is rough while the model waits to be built. Icons have no height.
    if (level !== 'icon') s.height = this.lod.anchors(bp.parts).height;
    const wear = damage > 2 / 3 ? 2 : damage > 1 / 3 ? 1 : 0;
    // Only what happens while it is watched throws pieces.
    const watched = s.frame === this.frameNo - 1;
    const newly = broken & ~s.broken;
    s.x = x;
    s.y = y;
    s.up = up;
    s.team = team;
    if (watched && !this.still) {
      if (wear > s.wear) this.scatter(s, x, y, e, damage > FLYER_HURT ? 2 : 1, 0, true);
      if (newly) this.scatter(s, x, y, e, 1, newly);
    }
    s.wear = wear;
    s.broken = broken;
    s.frame = this.frameNo;

    const pose = this.pose;
    pose.damage = damage;
    pose.seed = e;
    pose.broken = broken;
    pose.built = site ? builtOf(sites.f.progress[e]) : undefined;
    pose.stopped = !powered;
    const gait = this.source.gaits.get(e);
    pose.walk = gait && this.now - gait.movedAt <= 150 ? gait.phase * Math.PI * 2 : undefined;
    const turret = this.source.turrets.get(e)?.[0];
    const aim = this.aim(sprite, turret, structure);
    const spin = this.source.rotors.get(e)?.rotation ?? this.source.dishes.get(e)?.rotation ?? 0.5;
    const from = this.lod.count;
    if (site && level !== 'icon') this.lod.site(bp.parts, x, y, team, level);
    const siteEnd = this.lod.count;
    const mask = this.source.wallMasks.get(e);
    if (mask !== undefined && level !== 'icon') {
      this.lod.wall(bp.parts, mask, wallTower(mask, s.wallX, s.wallY), wallVariant(s.wallX, s.wallY), x, y, team, level, pose, aim);
    } else this.lod.unit(bp.parts, x, y, structure ? 0 : headingOf(sprite.rotation), team, level, aim, spin, pose);
    this.finish(from);
    if (level === 'icon') return;

    // What the state of its computer and power looks like, and everything `LodUnits` does not know of.
    const cpu = world.store(CpuStatus);
    const stunned = cpu.has(e) && cpu.f.state[e] === CpuState.Stunned;
    const fault = cpu.has(e) && cpu.f.fault[e] !== 0;
    const brightness = fault ? 0.7 : stunned ? 1.3 : powered || site ? 1 : 0.6;
    const lights = site ? 0 : powered ? (stunned ? 0.3 : 1) : 0;
    const small = state.isDrone(e) ? DRONE : 1;
    const kick = turret;
    const mount = kick && this.source.turretMount.get(kick);
    // The barrel's recoil: the turret sprite's offset from its mount, turned with the hull.
    let kx = 0, ky = 0;
    if (kick && mount) {
      const dx = (kick.x - mount.x) / this.source.tex, dy = (kick.y - mount.y) / this.source.tex;
      const c = Math.cos(sprite.rotation), n = Math.sin(sprite.rotation);
      kx = dx * c - dy * n;
      ky = dx * n + dy * c;
    }
    const list = this.lod.instances;
    for (let i = from; i < this.lod.count; i++) {
      const it = list[i];
      it.seed = e;
      it.x = x + (it.x - x) * small;
      it.y = y + (it.y - y) * small;
      it.z = it.z * small + up;
      it.scale = (it.scale ?? 1) * small;
      if (i < siteEnd) continue;
      if (this.turretModels.has(it.model)) {
        it.x += kx;
        it.y += ky;
      }
      it.brightness = (it.brightness ?? 1) * brightness;
      it.lights = lights;
      if (site) {
        it.built = pose.built;
        // A building is cut at a share of its whole height, turret and all; each piece of a wall by its own.
        it.top = mask === undefined ? s.height : undefined;
      } else it.built = undefined;
    }
    const heap = this.source.heaps.get(e);
    if (heap && heap.level > 0 && world.store(Cargo).has(e)) {
      const h = headingOf(sprite.rotation), back = bp.stats.radius ? 0.22 : 0.2;
      const load = this.props.get(4000 + heap.level) ?? this.prop(4000 + heap.level, () => ({ mesh: oreHeap(heap.level) }));
      this.put(load, x - Math.cos(h) * back, y - Math.sin(h) * back, s.height * 0.55 + up, h, team, 1);
    }
  }

  /** Fliers shot down and still falling. */
  private falling(): void {
    for (let i = 0; i < this.source.wrecks.length; i++) {
      const w = this.source.wrecks[i];
      const s = this.crashes.get(w);
      if (!s) continue;
      const t = wreckProgress(w, this.now);
      const ground = wreckGround(w, this.now);
      const from = this.lod.count;
      const pose = this.pose;
      pose.damage = 0.85;
      pose.seed = 0;
      pose.broken = s.broken;
      pose.built = undefined;
      pose.walk = undefined;
      pose.stopped = true;
      const level = this.level!;
      this.lod.unit(s.parts, ground.x, ground.y, headingOf(wreckRotation(w, t)), s.team, level, 0, 0, pose);
      this.finish(from);
      if (level === 'icon') continue;
      const up = wreckHeight(t) * (1 + AIR);
      for (let k = from; k < this.lod.count; k++) {
        const it = this.lod.instances[k];
        it.z += up;
        it.lights = 0;
        it.brightness = 1 - 0.45 * t;
      }
    }
  }
}
