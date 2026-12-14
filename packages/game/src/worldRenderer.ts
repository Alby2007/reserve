import {
  brokenWorkstations,
  deriveDoorOrientation,
  getEnclosedAreas,
  getRooms,
  isInBounds,
  itemTiles,
  tileIndex,
  type TilePosition,
  type World,
  type RoomEvaluation,
  type ItemFacing,
  type Command,
  type ItemType,
  getActiveBranch,
} from '@reserve/sim';
import { Application, Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';

import type { DimensionLabel } from './dimensionLabels';

import {
  type ItemArt,
  floorTextureAt,
  ROAD_COLUMN_COUNT,
  roadTextureAt,
  wallTextureAt,
  type GameArt,
} from './artState';
import {
  DOOR_SLIDE_DURATION_MS,
  doorIsOpen,
  doorSlideOffsetPx,
  vaultDoorSlideProgress,
} from './doorOpenness';
import { VAULT_DOOR_CLOSE_TICKS, VAULT_DOOR_OPEN_TICKS } from '@reserve/sim';
import type { CameraState } from './camera';
import { TILE_SIZE_PX } from './camera';
import type { DeepReadonly } from './deepReadonly';
import { tellerCounterFrameFacing } from './itemVisuals';
import { advancePersonMotion, type PersonMotion } from './peopleMotion';
import type { PeopleRole } from './peopleArt';
import {
  facingFromMotion,
  oppositePersonFacing,
  cosmeticPeopleLookIndex,
  customerLookSelection,
  peopleFrameForFacing,
  peopleSpriteLayout,
  personBadgeColour,
  type PersonFacing,
} from './peopleVisuals';
import { ROOM_LABEL_FONT_SIZE_PX, roomLabelScaleForZoom } from './roomLabels';
import { reconcileStackLabels } from './stackLabels';

const COLOURS = {
  ground: 0x5f7f4c,
  indoor: 0x8f826d,
  wall: 0x3f4650,
  door: 0xa6632a,
  vaultDoor: 0x6d28d9,
  hall: 0x38bdf8,
  vault: 0xfacc15,
  office: 0x34d399,
  grid: 0x2f3d2d,
  enclosed: 0x4fc3f7,
  validGhost: 0x44d66d,
  invalidGhost: 0xef4444,
  warningGhost: 0xf59e0b,
};

/**
 * Sprite for an item render exactly as it appears in the world: footprint
 * sizing for the two-tile desk and teller counter, bottom-aligned aspect
 * sizing for chairs and filing cabinets. Shared by the in-world item redraw
 * and the translucent placement ghost so the ghost always matches the placed
 * result. Returns null when the item type has no art — the caller falls back
 * to procedural drawing.
 */
function itemArtSprite(
  itemArt: ItemArt,
  type: ItemType,
  facing: ItemFacing,
  x: number,
  y: number,
): Sprite | null {
  if (type === 'desk' && itemArt.desk != null) {
    const sprite = new Sprite(itemArt.desk[facing]);
    const alongX = facing === 'north' || facing === 'south';
    sprite.width = (alongX ? 2 : 1) * TILE_SIZE_PX;
    sprite.height = (alongX ? 1 : 2) * TILE_SIZE_PX;
    sprite.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
    return sprite;
  }
  if (type === 'teller-counter' && itemArt.tellerCounter != null) {
    // The OakDesk frames are exactly the two-tile footprint: drawn at
    // natural scale. Counter facing is the staff side. The sheet's
    // north/south frames carry the mat opposite their name while east/west
    // carry it on the named side; choose the frame whose mat is on the faced
    // staff side, leaving the carved front toward customers.
    const sprite = new Sprite(itemArt.tellerCounter[tellerCounterFrameFacing(facing)]);
    const alongX = facing === 'north' || facing === 'south';
    sprite.width = (alongX ? 2 : 1) * TILE_SIZE_PX;
    sprite.height = (alongX ? 1 : 2) * TILE_SIZE_PX;
    sprite.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
    return sprite;
  }
  const artTexture =
    type === 'chair'
      ? (itemArt.chair?.[facing] ?? null)
      : type === 'filing-cabinet'
        ? (itemArt.filingCabinet?.[facing] ?? null)
        : type === 'safe'
          ? (itemArt.safe?.[facing] ?? null)
          : null;
  if (artTexture != null) {
    const sprite = new Sprite(artTexture);
    const height = (artTexture.height / artTexture.width) * TILE_SIZE_PX;
    sprite.width = TILE_SIZE_PX;
    sprite.height = height;
    sprite.position.set(x * TILE_SIZE_PX, (y + 1) * TILE_SIZE_PX - height);
    return sprite;
  }
  return null;
}

/**
 * Door frame jambs for orientation feedback, shared by the art-off fallback and
 * the placement ghost: dark strips at the two ends of the wall line the door
 * sits in, leaving the passage through the middle visually open. Horizontal
 * wall line — jambs east/west; vertical — jambs north/south.
 */
export function drawOrientationJambs(
  graphics: Graphics,
  orientation: 'horizontal' | 'vertical',
  offsetX = 0,
  offsetY = 0,
): void {
  const jamb = 0x1f2937;
  if (orientation === 'horizontal') {
    graphics.rect(offsetX, offsetY + 4, 4, TILE_SIZE_PX - 8).fill(jamb);
    graphics.rect(offsetX + TILE_SIZE_PX - 4, offsetY + 4, 4, TILE_SIZE_PX - 8).fill(jamb);
  } else {
    graphics.rect(offsetX + 4, offsetY, TILE_SIZE_PX - 8, 4).fill(jamb);
    graphics.rect(offsetX + 4, offsetY + TILE_SIZE_PX - 4, TILE_SIZE_PX - 8, 4).fill(jamb);
  }
}

/** Dimension-label font size in screen pixels: the original 12px scaled up 35% per user review. */
export const DIMENSION_LABEL_FONT_SIZE_PX = 12 * 1.35;

/* Shared text styles. A TextStyle carries a per-instance id that PixiJS 8 uses
   in its text-texture cache key, and keys the cache releases are nulled rather
   than deleted — so any code that builds a fresh style object per Text grows
   that cache key-set without bound until the browser itself throws (the
   day-125 playtest blank: RangeError after hours of queue labels). One shared
   instance means identical text reuses one cache entry everywhere, forever. */
const STACK_LABEL_STYLE = new TextStyle({
  fill: 0xffffff,
  fontSize: 11,
  fontWeight: 'bold',
  stroke: { color: 0x000000, width: 2 },
});
const ROOM_LABEL_STYLE_VALID = new TextStyle({
  fill: 0x22c55e,
  fontSize: ROOM_LABEL_FONT_SIZE_PX,
  fontWeight: 'bold',
});
const ROOM_LABEL_STYLE_INVALID = new TextStyle({
  fill: 0xef4444,
  fontSize: ROOM_LABEL_FONT_SIZE_PX,
  fontWeight: 'bold',
});
const DIMENSION_LABEL_STYLE = new TextStyle({
  fill: 0xffffff,
  fontSize: DIMENSION_LABEL_FONT_SIZE_PX,
  fontWeight: 'bold',
  stroke: { color: 0x000000, width: 3, join: 'round' },
});

interface PersonVisual {
  readonly root: Container;
  readonly sprite: Sprite;
  readonly fallback: Graphics;
  readonly badge: Graphics;
  facing: PersonFacing;
}

/** Owns Pixi display objects and treats the simulation world as deeply read-only. */
export class WorldRenderer {
  private readonly app: Application;
  private readonly world: DeepReadonly<World>;
  private readonly worldContainer = new Container();
  private readonly tileContainer = new Container();
  private readonly roomGraphics = new Graphics();
  private readonly roomLabels = new Container();
  private readonly itemContainer = new Container();
  private readonly peopleContainer = new Container();
  private readonly gridGraphics = new Graphics();
  private readonly highlightGraphics = new Graphics();
  private readonly brokenGraphics = new Graphics();
  private readonly ghostGraphics = new Graphics();
  private readonly ghostSpriteContainer = new Container();
  private readonly dimensionLabels = new Container();
  private readonly tileGraphics: Graphics[] = [];
  private readonly tileSprites: Sprite[] = [];
  private readonly doorContainer = new Container();
  private readonly doorSprites: Sprite[] = [];
  private readonly roadContainer = new Container();
  private readonly roadSprites: Sprite[] = [];
  private readonly roadFallback = new Graphics();
  private readonly hasRoad;
  private highlightEnclosed = false;
  private art: GameArt | null = null;
  private gridZoom = Number.NaN;
  private readonly peopleTransitions = new Map<string, PersonMotion>();
  /** Cosmetic openness per door tile key — derived from people positions, never sim state. */
  private readonly doorOpenStates = new Map<string, boolean>();
  /** Slide progress per door tile key, 0 closed to 1 fully pocketed — tweens toward the openness target. */
  private readonly doorSlideProgress = new Map<string, number>();
  /** Wall-clock timestamp of the last people-frame, for slide tweening. */
  private doorFrameTime: number | null = null;
  private readonly peopleVisuals = new Map<string, PersonVisual>();
  /** One reusable count label per stacked tile, keyed "x,y" — never recreated per frame. */
  private readonly stackLabels = new Map<string, Text>();
  /** Reusable room-name labels, indexed by order in the evaluation list. */
  private readonly roomLabelPool: Text[] = [];
  /** Reusable dimension labels, indexed by order in the drag's label list. */
  private readonly dimensionLabelPool: Text[] = [];

  private constructor(app: Application, world: DeepReadonly<World>) {
    this.app = app;
    this.world = world;
    // The decorative road sits west of the High Street plot at negative x,
    // underneath everything else. It never overlaps the plot itself.
    this.hasRoad = getActiveBranch(world).plotId === 'high-street';
    if (this.hasRoad) {
      this.worldContainer.addChild(this.roadContainer);
    }
    this.worldContainer.addChild(this.tileContainer);
    this.worldContainer.addChild(this.doorContainer);
    this.worldContainer.addChild(this.roomGraphics);
    this.worldContainer.addChild(this.itemContainer);
    this.worldContainer.addChild(this.brokenGraphics);
    this.peopleContainer.sortableChildren = true;
    this.worldContainer.addChild(this.peopleContainer);
    this.worldContainer.addChild(this.roomLabels);
    this.worldContainer.addChild(this.gridGraphics);
    this.worldContainer.addChild(this.highlightGraphics);
    this.worldContainer.addChild(this.ghostGraphics);
    this.worldContainer.addChild(this.ghostSpriteContainer);
    this.worldContainer.addChild(this.dimensionLabels);
    this.app.stage.addChild(this.worldContainer);

    for (let y = 0; y < getActiveBranch(world).grid.height; y += 1) {
      for (let x = 0; x < getActiveBranch(world).grid.width; x += 1) {
        const graphics = new Graphics();
        graphics.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
        this.tileContainer.addChild(graphics);
        this.tileGraphics.push(graphics);
        // One reused sprite per tile for art rendering. It is resized once to
        // the tile size and only ever re-pointed at shared per-cell textures;
        // the textures themselves are never destroyed.
        const sprite = new Sprite();
        sprite.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
        sprite.width = TILE_SIZE_PX;
        sprite.height = TILE_SIZE_PX;
        sprite.visible = false;
        this.tileContainer.addChild(sprite);
        this.tileSprites.push(sprite);
        // One reused overlay sprite per tile for the door leaf. Door leaves
        // are mostly transparent, so they draw over the tile's own floor
        // rather than replacing it.
        const doorSprite = new Sprite();
        doorSprite.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
        doorSprite.width = TILE_SIZE_PX;
        doorSprite.height = TILE_SIZE_PX;
        doorSprite.visible = false;
        this.doorContainer.addChild(doorSprite);
        this.doorSprites.push(doorSprite);
      }
    }

    if (this.hasRoad) {
      // Rows span exactly the plot height: the strip ends flush with the
      // plot's north and south edges.
      const rows = getActiveBranch(world).grid.height;
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < ROAD_COLUMN_COUNT; column += 1) {
          const sprite = new Sprite();
          sprite.position.set((column - ROAD_COLUMN_COUNT) * TILE_SIZE_PX, row * TILE_SIZE_PX);
          sprite.width = TILE_SIZE_PX;
          sprite.height = TILE_SIZE_PX;
          sprite.visible = false;
          this.roadContainer.addChild(sprite);
          this.roadSprites.push(sprite);
        }
      }
      this.roadContainer.addChild(this.roadFallback);
      this.redrawRoad();
    }

    for (let index = 0; index < this.tileGraphics.length; index += 1) {
      this.drawTile(index);
    }
    this.redrawItems();
    this.redrawRooms();
  }

  public static async create(
    host: HTMLElement,
    world: DeepReadonly<World>,
  ): Promise<WorldRenderer> {
    const app = new Application();
    await app.init({
      antialias: false,
      backgroundColor: 0x1a1a1a,
      resizeTo: host,
    });
    host.appendChild(app.canvas);
    return new WorldRenderer(app, world);
  }

  public resize(): void {
    this.app.resize();
  }

  public get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  public get plotWidthPx(): number {
    return getActiveBranch(this.world).grid.width * TILE_SIZE_PX;
  }

  public get plotHeightPx(): number {
    return getActiveBranch(this.world).grid.height * TILE_SIZE_PX;
  }

  public setCamera(camera: CameraState): void {
    this.worldContainer.position.set(-camera.x * camera.zoom, -camera.y * camera.zoom);
    this.worldContainer.scale.set(camera.zoom);
    for (const label of this.roomLabels.children) {
      label.scale.set(roomLabelScaleForZoom(camera.zoom));
    }
    for (const label of this.dimensionLabels.children) {
      label.scale.set(roomLabelScaleForZoom(camera.zoom));
    }
    if (camera.zoom !== this.gridZoom) {
      this.gridZoom = camera.zoom;
      this.redrawGrid();
    }
  }

  public redrawTiles(positions: readonly TilePosition[]): void {
    const grid = getActiveBranch(this.world).grid;
    const seen = new Set<number>();
    for (const position of positions) {
      // Walls autotile from their neighbours, so any change also redraws the
      // four cardinal neighbours. Out-of-bounds positions are skipped.
      const candidates = [
        position,
        { x: position.x, y: position.y - 1 },
        { x: position.x + 1, y: position.y },
        { x: position.x, y: position.y + 1 },
        { x: position.x - 1, y: position.y },
      ];
      for (const candidate of candidates) {
        if (!isInBounds(grid, candidate.x, candidate.y)) continue;
        const index = tileIndex(grid, candidate.x, candidate.y);
        if (seen.has(index)) continue;
        seen.add(index);
        this.drawTile(index);
      }
    }
  }

  /** Attach the loaded art (or null for flat colours) and redraw everything. */
  public setArt(art: GameArt | null): void {
    this.art = art;
    for (let index = 0; index < this.tileGraphics.length; index += 1) {
      this.drawTile(index);
    }
    this.redrawItems();
    this.redrawRooms();
    this.redrawGrid();
    this.redrawRoad();
  }

  public setHighlightEnclosed(enabled: boolean): void {
    if (this.highlightEnclosed === enabled) {
      return;
    }

    this.highlightEnclosed = enabled;
    this.redrawHighlight();
  }

  public redrawHighlight(): void {
    this.highlightGraphics.clear();
    if (!this.highlightEnclosed) {
      return;
    }

    for (const area of getEnclosedAreas(getActiveBranch(this.world))) {
      for (const position of area.tiles) {
        this.highlightGraphics
          .rect(
            position.x * TILE_SIZE_PX + 1,
            position.y * TILE_SIZE_PX + 1,
            TILE_SIZE_PX - 2,
            TILE_SIZE_PX - 2,
          )
          .fill({ color: COLOURS.enclosed, alpha: area.allFloored ? 0.32 : 0.18 });
      }
    }
  }

  public redrawItems(): void {
    for (const child of this.itemContainer.removeChildren()) {
      child.destroy();
    }

    for (const item of getActiveBranch(this.world).items) {
      const itemArt = this.art?.items;
      if (itemArt !== undefined) {
        const sprite = itemArtSprite(itemArt, item.type, item.facing, item.x, item.y);
        if (sprite !== null) {
          this.itemContainer.addChild(sprite);
          continue;
        }
      }
      const graphics = new Graphics();
      graphics.position.set(item.x * TILE_SIZE_PX, item.y * TILE_SIZE_PX);
      if (item.type === 'teller-counter') {
        // Two-tile footprint: the counter body spans both tiles, with the
        // facing arrow pointing into the faced staff side of the anchor tile.
        const alongX = item.facing === 'north' || item.facing === 'south';
        const length = TILE_SIZE_PX + 24;
        graphics.rect(4, 6, alongX ? length : 24, alongX ? 20 : length).fill(0x7c4a21);
        graphics.rect(4, 6, alongX ? length : 3, alongX ? 3 : length).fill(0xd6a65a);
        if (item.facing === 'north') {
          graphics.moveTo(16, 2).lineTo(10, 9).lineTo(22, 9).closePath().fill(0xfde047);
        } else if (item.facing === 'south') {
          graphics.moveTo(16, 30).lineTo(10, 23).lineTo(22, 23).closePath().fill(0xfde047);
        } else if (item.facing === 'east') {
          graphics.moveTo(30, 16).lineTo(23, 10).lineTo(23, 22).closePath().fill(0xfde047);
        } else {
          graphics.moveTo(2, 16).lineTo(9, 10).lineTo(9, 22).closePath().fill(0xfde047);
        }
      } else if (item.type === 'chair') {
        graphics.circle(16, 16, 8).fill(0x67e8f9);
        graphics.circle(16, 16, 4).fill(0x155e75);
      } else if (item.type === 'desk') {
        const alongX = item.facing === 'north' || item.facing === 'south';
        const length = TILE_SIZE_PX + 24;
        graphics.rect(4, 6, alongX ? length : 24, alongX ? 20 : length).fill(0x8b5a2b);
        graphics.rect(7, 9, alongX ? length - 6 : 18, alongX ? 4 : length - 6).fill(0xd7b98a);
      } else if (item.type === 'filing-cabinet') {
        graphics.rect(8, 4, 16, 24).fill(0x94a3b8);
        graphics.rect(11, 9, 10, 2).fill(0x334155);
        graphics.rect(11, 17, 10, 2).fill(0x334155);
      } else {
        graphics.rect(5, 5, 22, 22).fill(0x1f2937);
        graphics.circle(16, 16, 5).fill(0xfacc15);
      }
      this.itemContainer.addChild(graphics);
    }
  }

  /**
   * Amber warning markers on every counter or loan desk that does not currently
   * work — whether something broke it or it was never finished. Redrawn with
   * the items; the derivation behind `brokenWorkstations` is cached per layout
   * revision, so the cost is the walk over the branch's items.
   */
  public redrawBrokenMarkers(): void {
    this.brokenGraphics.clear();
    const broken = brokenWorkstations(getActiveBranch(this.world));
    for (const item of [...broken.counters, ...broken.desks]) {
      const footprint = itemTiles(item);
      const centreX = (footprint[0]?.x ?? item.x) * TILE_SIZE_PX + TILE_SIZE_PX / 2;
      const topY = Math.min(...footprint.map((tile) => tile.y)) * TILE_SIZE_PX;
      // A small warning triangle above the footprint's first tile: amber fill,
      // dark exclamation stroke — readable at any zoom without a text glyph.
      const cx = centreX;
      const cy = topY + 9;
      this.brokenGraphics
        .moveTo(cx, cy - 7)
        .lineTo(cx - 7, cy + 6)
        .lineTo(cx + 7, cy + 6)
        .closePath()
        .fill({ color: COLOURS.warningGhost, alpha: 0.95 })
        .stroke({ color: 0x1f2937, width: 1 });
      this.brokenGraphics
        .moveTo(cx, cy - 3)
        .lineTo(cx, cy + 2)
        .stroke({ color: 0x1f2937, width: 2 });
      this.brokenGraphics.circle(cx, cy + 4.5, 1.2).fill(0x1f2937);
    }
  }

  public redrawPeople(progress = 1): void {
    const seen = new Set<string>();
    const amount = Math.max(0, Math.min(1, progress));
    // Everyone except the exact (-1,-1) sentinel is present in the world:
    // High Street pavement walkers legitimately stand at negative x or beyond
    // the grid rows while they walk the corridor.
    const present = (person: { x: number; y: number }): boolean =>
      !(person.x === -1 && person.y === -1);
    const people = [
      ...getActiveBranch(this.world)
        .staff.filter(present)
        .map((person) => ({
          ...person,
          kind: 'staff' as const,
        })),
      ...getActiveBranch(this.world)
        .customers.filter(present)
        .map((person) => ({
          ...person,
          kind: 'customer' as const,
        })),
    ];
    // Interpolated positions for door openness: doors start opening as someone
    // steps toward them rather than snapping on the discrete tile hop.
    const opennessPositions: { x: number; y: number }[] = [];

    const branch = getActiveBranch(this.world);
    for (const person of people) {
      seen.add(person.id);
      const transition = advancePersonMotion(
        this.peopleTransitions.get(person.id),
        this.world.tick,
        person.x,
        person.y,
      );
      this.peopleTransitions.set(person.id, transition);
      const drawX = transition.fromX + (transition.toX - transition.fromX) * amount;
      const drawY = transition.fromY + (transition.toY - transition.fromY) * amount;

      let visual = this.peopleVisuals.get(person.id);
      if (visual === undefined) {
        const colour = personBadgeColour(
          person.kind,
          person.kind === 'staff' ? person.role : null,
          person.kind === 'customer' ? person.visitType : null,
        );
        const root = new Container();
        const sprite = new Sprite();
        sprite.visible = false;
        const fallback = new Graphics();
        fallback.circle(16, 16, 9).fill(colour).stroke({ color: 0xffffff, width: 2 });
        fallback.circle(13, 14, 2).fill(0xffffff);
        const badge = new Graphics();
        badge.circle(16, 28, 3.5).fill(colour).stroke({ color: 0xffffff, width: 1 });
        badge.visible = false;
        root.addChild(sprite, fallback, badge);
        visual = { root, sprite, fallback, badge, facing: 'south' };
        this.peopleVisuals.set(person.id, visual);
        this.peopleContainer.addChild(root);
      }

      let facing = facingFromMotion(
        visual.facing,
        transition.fromX,
        transition.fromY,
        transition.toX,
        transition.toY,
      );
      const stationary = transition.fromX === transition.toX && transition.fromY === transition.toY;
      if (stationary && person.kind === 'staff' && person.status === 'at-counter') {
        const workstation = branch.items.find((item) => item.id === person.counterId);
        if (workstation !== undefined) facing = oppositePersonFacing(workstation.facing);
      }
      visual.facing = facing;

      let looks: readonly (readonly Texture[])[];
      let lookIndex: number | null;
      if (person.kind === 'staff') {
        // Staff keep their sim-owned cosmetic look, so the walking sprite
        // matches the staff-menu portrait — unchanged by the customer split.
        const staffRole: PeopleRole = person.role;
        looks = this.art?.people?.roles[staffRole] ?? [];
        lookIndex = cosmeticPeopleLookIndex(person.look, looks.length);
      } else {
        // Customers dress from the everyday/smart split keyed by population
        // name; the legacy single list with its id-hash is the exact fallback.
        const roles = this.art?.people?.roles;
        const selection = customerLookSelection(person.person.name, person.visitType, person.id, {
          everyday: roles?.['customer-everyday'].length ?? 0,
          smart: roles?.['customer-smart'].length ?? 0,
          legacy: roles?.customer.length ?? 0,
        });
        looks = selection === null || roles === undefined ? [] : roles[selection.role];
        lookIndex = selection?.index ?? null;
      }
      const frames = lookIndex === null ? null : (looks[lookIndex] ?? null);
      if (frames !== null) {
        const choice = peopleFrameForFacing(visual.facing);
        const texture = frames[choice.frameIndex];
        if (texture !== undefined) {
          const layout = peopleSpriteLayout(choice, texture.width, texture.height, TILE_SIZE_PX);
          visual.sprite.texture = texture;
          visual.sprite.scale.set(layout.mirrored ? -layout.scale : layout.scale, layout.scale);
          visual.sprite.position.set(layout.x, layout.y);
          visual.sprite.visible = true;
          visual.fallback.visible = false;
          visual.badge.visible = true;
        } else {
          visual.sprite.visible = false;
          visual.fallback.visible = true;
          visual.badge.visible = false;
        }
      } else {
        visual.sprite.visible = false;
        visual.fallback.visible = true;
        visual.badge.visible = false;
      }

      visual.root.position.set(drawX * TILE_SIZE_PX, drawY * TILE_SIZE_PX);
      visual.root.zIndex = drawY;
      opennessPositions.push({ x: drawX, y: drawY });
    }

    for (const id of [...this.peopleTransitions.keys()]) {
      if (!seen.has(id)) this.peopleTransitions.delete(id);
    }
    for (const [id, visual] of [...this.peopleVisuals.entries()]) {
      if (!seen.has(id)) {
        this.peopleVisuals.delete(id);
        visual.root.destroy({ children: true });
      }
    }

    const stacks = new Map<string, number>();
    for (const customer of getActiveBranch(this.world).customers) {
      if (customer.x === -1 && customer.y === -1) continue;
      const tileKey = `${customer.x},${customer.y}`;
      stacks.set(tileKey, (stacks.get(tileKey) ?? 0) + 1);
    }
    reconcileStackLabels(
      stacks,
      this.stackLabels,
      STACK_LABEL_STYLE,
      (label) => this.peopleContainer.addChild(label),
      TILE_SIZE_PX,
    );

    this.updateDoorOpenness(opennessPositions, amount);
  }

  /**
   * Cosmetic open/closed state for every door tile, derived each frame from
   * the interpolated positions already computed for the people layer — zero
   * sim state, exactly as the brief prescribes. Only tiles whose state flipped
   * redraw, so the cost is a cheap grid scan plus at most a handful of tile
   * redraws around pass-throughs.
   */
  private updateDoorOpenness(people: readonly { x: number; y: number }[], tickAlpha = 0): void {
    const now = performance.now();
    const elapsedMs = this.doorFrameTime === null ? 0 : Math.min(100, now - this.doorFrameTime);
    this.doorFrameTime = now;
    const grid = getActiveBranch(this.world).grid;
    for (let index = 0; index < grid.tiles.length; index += 1) {
      const structure = grid.tiles[index]?.structure;
      if (structure === 'vault-door') {
        // Functional door: openness is authoritative sim state, but the leaf's
        // drawn position interpolates between ticks with the frame alpha —
        // the same renderer-side smoothing people movement uses, never new
        // sim state. Moving phases change value every frame and redraw every
        // frame; settled phases hold a constant value and cost nothing.
        const tile = grid.tiles[index];
        const x = index % grid.width;
        const y = Math.floor(index / grid.width);
        const key = `${x},${y}`;
        const progress = vaultDoorSlideProgress(
          tile?.vaultDoor?.phase,
          tile?.vaultDoor?.sinceTick ?? 0,
          this.world.tick,
          VAULT_DOOR_OPEN_TICKS,
          VAULT_DOOR_CLOSE_TICKS,
          tickAlpha,
        );
        if ((this.doorSlideProgress.get(key) ?? 0) !== progress) {
          this.doorSlideProgress.set(key, progress);
          this.drawTile(index);
        }
        continue;
      }
      if (structure !== 'door') {
        continue;
      }
      const x = index % grid.width;
      const y = Math.floor(index / grid.width);
      const key = `${x},${y}`;
      const open = doorIsOpen(people, x, y);
      if ((this.doorOpenStates.get(key) ?? false) !== open) {
        this.doorOpenStates.set(key, open);
      }
      const target = open ? 1 : 0;
      const progress = this.doorSlideProgress.get(key) ?? 0;
      if (progress !== target) {
        const step = elapsedMs / DOOR_SLIDE_DURATION_MS;
        const next =
          target > progress ? Math.min(target, progress + step) : Math.max(target, progress - step);
        this.doorSlideProgress.set(key, next);
        // Animating doors redraw every frame; settled doors fall out of this
        // branch and cost nothing — the discipline the brief calls out.
        this.drawTile(index);
      }
    }
  }

  /**
   * The permanent room overlays (tile tinting plus the name/validity labels) render only
   * in Rooms mode; a finished bank stays clean in every other mode. Toggling container
   * visibility is instant and keeps the drawn geometry warm, so re-entering the Rooms
   * menu never pays a redraw.
   */
  public setRoomOverlayVisible(visible: boolean): void {
    this.roomGraphics.visible = visible;
    this.roomLabels.visible = visible;
  }

  public redrawRooms(
    rooms: readonly RoomEvaluation[] = getRooms(getActiveBranch(this.world)),
  ): void {
    this.roomGraphics.clear();

    const colours: Record<string, number> = {
      'banking-hall': COLOURS.hall,
      vault: COLOURS.vault,
      office: COLOURS.office,
    };
    const names: Record<string, string> = {
      'banking-hall': 'Hall',
      vault: 'Vault',
      office: 'Office',
    };

    for (const room of rooms) {
      const colour = colours[room.roomType] ?? 0xffffff;
      for (const position of room.tiles) {
        this.roomGraphics
          .rect(
            position.x * TILE_SIZE_PX + 2,
            position.y * TILE_SIZE_PX + 2,
            TILE_SIZE_PX - 4,
            TILE_SIZE_PX - 4,
          )
          .fill({
            color: colour,
            alpha: this.art != null ? (room.valid ? 0.1 : 0.22) : room.valid ? 0.22 : 0.3,
          })
          .stroke({
            color: room.valid ? 0x22c55e : 0xef4444,
            width: room.valid ? 1 : 2,
            alpha: this.art != null ? (room.valid ? 0.2 : 0.6) : room.valid ? 0.35 : 0.7,
          });
      }

      const first = room.tiles[0];
      if (first !== undefined) {
        // Pooled reuse, as with the stack labels: even though room redraws are
        // rare, fresh style objects would still add permanent keys to PixiJS's
        // text-texture cache on every one.
        const index = rooms.indexOf(room);
        let label = this.roomLabelPool[index];
        if (label === undefined) {
          label = new Text({ text: '', style: ROOM_LABEL_STYLE_VALID });
          this.roomLabelPool[index] = label;
          this.roomLabels.addChild(label);
        }
        const wantedStyle = room.valid ? ROOM_LABEL_STYLE_VALID : ROOM_LABEL_STYLE_INVALID;
        if (label.style !== wantedStyle) label.style = wantedStyle;
        const text = `${names[room.roomType] ?? room.roomType} ${room.valid ? '✓' : '✗'}`;
        if (label.text !== text) label.text = text;
        label.scale.set(
          Number.isFinite(this.gridZoom) && this.gridZoom > 0
            ? roomLabelScaleForZoom(this.gridZoom)
            : 1,
        );
        label.position.set(first.x * TILE_SIZE_PX + 2, first.y * TILE_SIZE_PX + 1);
        label.visible = true;
      }
    }
    for (let index = rooms.length; index < this.roomLabelPool.length; index += 1) {
      const label = this.roomLabelPool[index];
      if (label !== undefined) label.visible = false;
    }
  }

  /**
   * Placement ghost for the hovered or dragged command: translucent green/red
   * tile underlay for validity, plus — when the art is loaded — the actual
   * sprite the placement would produce, semi-transparent, rotating with the
   * item facing or sitting in the chosen door wall line. The sprite replaces
   * the abstract facing arrow and door jambs as the primary read when it can
   * draw; both stay as the art-off fallback. Validity reads from the underlay
   * tint in every mode — implementer's choice per the brief, reported in the
   * PR.
   */
  public drawGhost(
    positions: readonly TilePosition[],
    ok: boolean,
    command: Command | null = null,
    warningOutlines: readonly (readonly TilePosition[])[] = [],
  ): void {
    this.ghostGraphics.clear();
    for (const child of this.ghostSpriteContainer.removeChildren()) {
      child.destroy();
    }
    const grid = getActiveBranch(this.world).grid;
    const facing = command?.type === 'item.place' ? command.facing : null;
    const doorish = command?.type === 'build.door' || command?.type === 'build.vault-door';

    let commandInBounds = false;
    if (command != null && 'x' in command && 'y' in command) {
      commandInBounds = isInBounds(grid, command.x, command.y);
    }
    const doorOrientation =
      doorish && command != null && commandInBounds
        ? (command.orientation ?? this.doorOrientation(command.x, command.y))
        : null;

    let itemSpriteDrawn = false;
    let doorSpriteDrawn = false;
    if (command != null && commandInBounds) {
      if (command.type === 'item.place' && this.art != null) {
        const sprite = itemArtSprite(
          this.art.items,
          command.itemType,
          command.facing,
          command.x,
          command.y,
        );
        if (sprite !== null) {
          sprite.alpha = 0.55;
          this.ghostSpriteContainer.addChild(sprite);
          itemSpriteDrawn = true;
        }
      } else if (doorish && doorOrientation !== null) {
        const doorArt = command.type === 'build.vault-door' ? this.art?.vaultDoor : this.art?.door;
        if (doorArt != null) {
          const leaf = doorOrientation === 'horizontal' ? doorArt.horizontal : doorArt.vertical;
          const sprite = new Sprite(leaf);
          sprite.position.set(command.x * TILE_SIZE_PX, command.y * TILE_SIZE_PX);
          sprite.width = TILE_SIZE_PX;
          sprite.height = TILE_SIZE_PX;
          sprite.alpha = 0.55;
          this.ghostSpriteContainer.addChild(sprite);
          doorSpriteDrawn = true;
        }
      }
    }

    const colour = !ok
      ? COLOURS.invalidGhost
      : warningOutlines.length > 0
        ? COLOURS.warningGhost
        : COLOURS.validGhost;
    for (const position of positions) {
      if (!isInBounds(grid, position.x, position.y)) {
        continue;
      }
      const left = position.x * TILE_SIZE_PX;
      const top = position.y * TILE_SIZE_PX;
      this.ghostGraphics
        .rect(left + 1, top + 1, TILE_SIZE_PX - 2, TILE_SIZE_PX - 2)
        .fill({ color: colour, alpha: 0.36 });

      if (doorOrientation !== null && !doorSpriteDrawn && position === positions[0]) {
        drawOrientationJambs(this.ghostGraphics, doorOrientation, left, top);
      }

      if (facing !== null && !itemSpriteDrawn && position === positions[0]) {
        const centreX = left + TILE_SIZE_PX / 2;
        const centreY = top + TILE_SIZE_PX / 2;
        if (facing === 'north') {
          this.ghostGraphics
            .moveTo(centreX, top + 4)
            .lineTo(centreX - 6, top + 14)
            .lineTo(centreX + 6, top + 14)
            .closePath()
            .fill(0xfde047);
        } else if (facing === 'south') {
          this.ghostGraphics
            .moveTo(centreX, top + TILE_SIZE_PX - 4)
            .lineTo(centreX - 6, top + TILE_SIZE_PX - 14)
            .lineTo(centreX + 6, top + TILE_SIZE_PX - 14)
            .closePath()
            .fill(0xfde047);
        } else if (facing === 'east') {
          this.ghostGraphics
            .moveTo(left + TILE_SIZE_PX - 4, centreY)
            .lineTo(left + TILE_SIZE_PX - 14, centreY - 6)
            .lineTo(left + TILE_SIZE_PX - 14, centreY + 6)
            .closePath()
            .fill(0xfde047);
        } else {
          this.ghostGraphics
            .moveTo(left + 4, centreY)
            .lineTo(left + 14, centreY - 6)
            .lineTo(left + 14, centreY + 6)
            .closePath()
            .fill(0xfde047);
        }
      }
    }

    // Amber strokes around every workstation the command would stop working:
    // the warning read that pairs with the amber ghost underlay.
    for (const footprint of warningOutlines) {
      for (const position of footprint) {
        if (!isInBounds(grid, position.x, position.y)) continue;
        this.ghostGraphics
          .rect(
            position.x * TILE_SIZE_PX + 1,
            position.y * TILE_SIZE_PX + 1,
            TILE_SIZE_PX - 2,
            TILE_SIZE_PX - 2,
          )
          .stroke({ color: COLOURS.warningGhost, width: 2, alpha: 0.95 });
      }
    }
  }

  /**
   * Dimension labels for the active build drag: world-anchored so they pan
   * and zoom with the rectangle they measure, counter-scaled like room labels
   * so their screen size stays constant. Bare numbers with no backing plate —
   * the cleaner look the user chose after seeing the real thing — with only a
   * thin dark stroke so the white digits survive bright pavement and void
   * alike (disclosed in the PR per the brief).
   */
  public drawDimensionLabels(labels: readonly DimensionLabel[]): void {
    const zoom = Number.isFinite(this.gridZoom) && this.gridZoom > 0 ? this.gridZoom : 1;
    const scale = roomLabelScaleForZoom(zoom);
    // Pooled reuse on every pointer move, same disease and cure as the stack
    // labels: destroy-and-recreate here leaks a permanent text-texture cache
    // key per move, even though the numbers themselves change honestly.
    for (let index = 0; index < labels.length; index += 1) {
      const label = labels[index];
      if (label === undefined) continue;
      let text = this.dimensionLabelPool[index];
      if (text === undefined) {
        text = new Text({ text: '', style: DIMENSION_LABEL_STYLE });
        text.anchor.set(0.5);
        this.dimensionLabelPool[index] = text;
        this.dimensionLabels.addChild(text);
      }
      if (text.text !== label.text) text.text = label.text;
      text.position.set(label.x * TILE_SIZE_PX, label.y * TILE_SIZE_PX);
      text.scale.set(scale);
      text.visible = true;
    }
    for (let index = labels.length; index < this.dimensionLabelPool.length; index += 1) {
      const text = this.dimensionLabelPool[index];
      if (text !== undefined) text.visible = false;
    }
  }

  public clearGhost(): void {
    this.ghostGraphics.clear();
    for (const child of this.ghostSpriteContainer.removeChildren()) {
      child.destroy();
    }
    this.drawDimensionLabels([]);
  }

  public destroy(): void {
    // Never destroy textures or their sources: the art textures are
    // module-cached and shared across renderer instances, so tearing them
    // down here would poison every later renderer in this page's lifetime.
    this.app.destroy(true, { children: true, texture: false, textureSource: false });
  }

  private drawTile(index: number): void {
    const grid = getActiveBranch(this.world).grid;
    const tile = grid.tiles[index];
    const graphics = this.tileGraphics[index];
    if (tile === undefined || graphics === undefined) {
      return;
    }

    graphics.clear();
    const x = index % grid.width;
    const y = Math.floor(index / grid.width);
    const sprite = this.tileSprites[index];

    // Door leaves are transparent overlays: the doorway keeps its own floor
    // underneath, drawn exactly as if the tile were open floor.
    const doorType =
      tile.structure === 'door' || tile.structure === 'vault-door' ? tile.structure : null;
    const doorArt =
      doorType === 'door'
        ? (this.art?.door ?? null)
        : doorType === 'vault-door'
          ? (this.art?.vaultDoor ?? null)
          : null;
    const doorOverlay = this.doorSprites[index];
    if (doorOverlay !== undefined) {
      doorOverlay.visible = false;
    }

    let artTexture = null;
    if (tile.structure === 'wall' && this.art?.wall != null) {
      artTexture = wallTextureAt(this.art.wall, this.wallMask(x, y));
    } else if ((tile.structure === 'none' || doorArt !== null) && this.art != null) {
      const floor = tile.floor === 'indoor' ? this.art.indoor : this.art.ground;
      if (floor != null) {
        artTexture = floorTextureAt(floor, x, y);
      }
    }

    if (doorArt !== null && doorOverlay !== undefined && doorType !== null) {
      const horizontal = this.doorOrientation(x, y) === 'horizontal';
      doorOverlay.texture = horizontal ? doorArt.horizontal : doorArt.vertical;
      // Pocket-door slide (brief-specified, no new sprites): the leaf travels
      // a full tile along the wall line into the hinge-side neighbour — always
      // a wall tile because placement validation requires in-line support on
      // both sides. Horizontal hinge side is door-type specific: east for
      // wooden doors, west for vault doors. Vertical doors slide north.
      const progress = this.doorSlideProgress.get(`${x},${y}`) ?? 0;
      const slide = doorSlideOffsetPx(
        doorType,
        horizontal ? 'horizontal' : 'vertical',
        progress,
        TILE_SIZE_PX,
      );
      doorOverlay.position.set(x * TILE_SIZE_PX + slide.dx, y * TILE_SIZE_PX + slide.dy);
      doorOverlay.visible = true;
    }

    if (artTexture !== null && sprite !== undefined) {
      sprite.texture = artTexture;
      sprite.visible = true;
      graphics.visible = false;
      return;
    }
    if (sprite !== undefined) {
      sprite.visible = false;
    }
    graphics.visible = true;

    const fallbackOpen =
      doorArt === null && doorType !== null && this.doorOpenStates.get(`${x},${y}`) === true;
    const fallbackProgress =
      doorArt === null && doorType !== null ? (this.doorSlideProgress.get(`${x},${y}`) ?? 0) : 0;
    let colour = tile.floor === 'indoor' ? COLOURS.indoor : COLOURS.ground;
    if (tile.structure === 'wall') {
      colour = COLOURS.wall;
    } else if (tile.structure === 'door' && doorArt === null && fallbackProgress === 0) {
      colour = COLOURS.door;
    } else if (tile.structure === 'vault-door' && fallbackProgress === 0) {
      colour = COLOURS.vaultDoor;
    }

    graphics.rect(0, 0, TILE_SIZE_PX, TILE_SIZE_PX).fill(colour);
    if (tile.structure === 'vault-door' && fallbackProgress === 0) {
      graphics.rect(7, 7, 18, 18).fill(0x312e81);
      const horizontal = this.doorOrientation(x, y) === 'horizontal';
      if (horizontal) {
        graphics.rect(9, 14, 14, 4).fill(0xfacc15);
      } else {
        graphics.rect(14, 9, 4, 14).fill(0xfacc15);
      }
    }
    if ((tile.structure === 'door' || tile.structure === 'vault-door') && doorArt === null) {
      drawOrientationJambs(graphics, this.doorOrientation(x, y));
    }
    if (doorType !== null && (fallbackOpen || fallbackProgress > 0)) {
      // The flat representation mirrors the sprite slide exactly, frame for
      // frame: passage clearing as the leaf slab travels into the hinge-side
      // wall pocket (door-type specific horizontally, north vertically).
      const horizontal = this.doorOrientation(x, y) === 'horizontal';
      const leaf = tile.structure === 'vault-door' ? COLOURS.vaultDoor : COLOURS.door;
      const slide = doorSlideOffsetPx(
        doorType,
        horizontal ? 'horizontal' : 'vertical',
        fallbackProgress,
        TILE_SIZE_PX,
      );
      graphics.rect(slide.dx, slide.dy, TILE_SIZE_PX, TILE_SIZE_PX).fill(leaf);
    }
  }

  /** Neighbour bitmask for wall autotiling; doors and vault doors count as wall. */
  private wallMask(x: number, y: number): number {
    const grid = getActiveBranch(this.world).grid;
    const connects = (nx: number, ny: number): boolean => {
      if (!isInBounds(grid, nx, ny)) return false;
      const structure = grid.tiles[tileIndex(grid, nx, ny)]?.structure;
      return structure === 'wall' || structure === 'door' || structure === 'vault-door';
    };
    let mask = 0;
    if (connects(x, y - 1)) mask |= 1;
    if (connects(x + 1, y)) mask |= 2;
    if (connects(x, y + 1)) mask |= 4;
    if (connects(x - 1, y)) mask |= 8;
    return mask;
  }

  /**
   * Wall line orientation for a door tile: neighbours east or west mean the
   * wall runs horizontally, so the passage crosses it north-south.
   */
  private doorOrientation(x: number, y: number): 'horizontal' | 'vertical' {
    const grid = getActiveBranch(this.world).grid;
    const explicit = grid.tiles[tileIndex(grid, x, y)]?.doorOrientation;
    return explicit ?? deriveDoorOrientation(grid, x, y);
  }

  /**
   * Decorative road west of the High Street plot. Art path: one sprite per
   * cell pointed at shared extracted textures. Fallback: flat asphalt strip
   * with pavement edge columns and painted dashes in the same geometry.
   */
  private redrawRoad(): void {
    if (!this.hasRoad) {
      return;
    }
    const road = this.art?.road ?? null;
    const rows = getActiveBranch(this.world).grid.height;
    if (road !== null) {
      for (let index = 0; index < this.roadSprites.length; index += 1) {
        const column = index % ROAD_COLUMN_COUNT;
        const row = Math.floor(index / ROAD_COLUMN_COUNT);
        const sprite = this.roadSprites[index]!;
        sprite.texture = roadTextureAt(road, column, row);
        sprite.visible = true;
      }
      this.roadFallback.visible = false;
      this.roadFallback.clear();
      return;
    }
    for (const sprite of this.roadSprites) {
      sprite.visible = false;
    }
    this.roadFallback.visible = true;
    this.roadFallback.clear();
    const left = -ROAD_COLUMN_COUNT * TILE_SIZE_PX;
    const top = 0;
    const heightPx = rows * TILE_SIZE_PX;
    // Asphalt lanes: columns 1..5.
    this.roadFallback.rect(left + TILE_SIZE_PX, top, TILE_SIZE_PX * 5, heightPx).fill(0x2e2e33);
    // Concrete pavements: column 0 west, kerbed column 6 plus the kerb-free
    // plain continuation column 7 east (identical slab colour mid-pavement).
    this.roadFallback.rect(left, top, TILE_SIZE_PX, heightPx).fill(0x8a8a86);
    this.roadFallback.rect(-TILE_SIZE_PX * 2, top, TILE_SIZE_PX * 2, heightPx).fill(0x8a8a86);
    // Solid white edge lines where asphalt meets pavement.
    this.roadFallback
      .rect(left + TILE_SIZE_PX + 1, top, 2, heightPx)
      .fill({ color: 0xd8d8d0, alpha: 0.85 });
    this.roadFallback
      .rect(-TILE_SIZE_PX * 2 - 3, top, 2, heightPx)
      .fill({ color: 0xd8d8d0, alpha: 0.85 });
    // Dashed centreline down column 3: long dashes with regular gaps.
    const centreX = left + 3 * TILE_SIZE_PX + TILE_SIZE_PX / 2 - 2;
    for (let y = top + 6; y < top + heightPx - 20; y += TILE_SIZE_PX) {
      this.roadFallback.rect(centreX, y, 4, 20).fill({ color: 0xd8d8d0, alpha: 0.8 });
    }
  }

  private redrawGrid(): void {
    const widthPx = this.plotWidthPx;
    const heightPx = this.plotHeightPx;
    this.gridGraphics.clear();
    for (let x = 0; x <= getActiveBranch(this.world).grid.width; x += 1) {
      this.gridGraphics.moveTo(x * TILE_SIZE_PX, 0).lineTo(x * TILE_SIZE_PX, heightPx);
    }
    for (let y = 0; y <= getActiveBranch(this.world).grid.height; y += 1) {
      this.gridGraphics.moveTo(0, y * TILE_SIZE_PX).lineTo(widthPx, y * TILE_SIZE_PX);
    }

    const zoom = Number.isFinite(this.gridZoom) && this.gridZoom > 0 ? this.gridZoom : 1;
    this.gridGraphics.stroke({
      color: COLOURS.grid,
      width: 1.5 / zoom,
      alpha: this.art != null ? 0.12 : 0.32,
    });
  }
}
