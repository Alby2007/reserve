import {
  getEnclosedAreas,
  isInBounds,
  tileIndex,
  type TilePosition,
  type World,
} from '@reserve/sim';
import { Application, Container, Graphics } from 'pixi.js';

import type { CameraState } from './camera';
import { TILE_SIZE_PX } from './camera';
import type { DeepReadonly } from './deepReadonly';

const COLOURS = {
  ground: 0x5f7f4c,
  indoor: 0x8f826d,
  wall: 0x3f4650,
  door: 0xa6632a,
  grid: 0x2f3d2d,
  enclosed: 0x4fc3f7,
  validGhost: 0x44d66d,
  invalidGhost: 0xef4444,
};

/** Owns Pixi display objects and treats the simulation world as deeply read-only. */
export class WorldRenderer {
  private readonly app: Application;
  private readonly world: DeepReadonly<World>;
  private readonly worldContainer = new Container();
  private readonly tileContainer = new Container();
  private readonly gridGraphics = new Graphics();
  private readonly highlightGraphics = new Graphics();
  private readonly ghostGraphics = new Graphics();
  private readonly tileGraphics: Graphics[] = [];
  private highlightEnclosed = false;
  private gridZoom = Number.NaN;

  private constructor(app: Application, world: DeepReadonly<World>) {
    this.app = app;
    this.world = world;
    this.worldContainer.addChild(this.tileContainer);
    this.worldContainer.addChild(this.gridGraphics);
    this.worldContainer.addChild(this.highlightGraphics);
    this.worldContainer.addChild(this.ghostGraphics);
    this.app.stage.addChild(this.worldContainer);

    for (let y = 0; y < world.grid.height; y += 1) {
      for (let x = 0; x < world.grid.width; x += 1) {
        const graphics = new Graphics();
        graphics.position.set(x * TILE_SIZE_PX, y * TILE_SIZE_PX);
        this.tileContainer.addChild(graphics);
        this.tileGraphics.push(graphics);
      }
    }

    for (let index = 0; index < this.tileGraphics.length; index += 1) {
      this.drawTile(index);
    }
  }

  public static async create(
    host: HTMLElement,
    world: DeepReadonly<World>,
  ): Promise<WorldRenderer> {
    const app = new Application();
    await app.init({
      antialias: false,
      backgroundColor: 0x22311f,
      resizeTo: host,
    });
    host.appendChild(app.canvas);
    return new WorldRenderer(app, world);
  }

  public get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  public get plotWidthPx(): number {
    return this.world.grid.width * TILE_SIZE_PX;
  }

  public get plotHeightPx(): number {
    return this.world.grid.height * TILE_SIZE_PX;
  }

  public setCamera(camera: CameraState): void {
    this.worldContainer.position.set(-camera.x * camera.zoom, -camera.y * camera.zoom);
    this.worldContainer.scale.set(camera.zoom);
    if (camera.zoom !== this.gridZoom) {
      this.gridZoom = camera.zoom;
      this.redrawGrid();
    }
  }

  public redrawTiles(positions: readonly TilePosition[]): void {
    for (const position of positions) {
      if (isInBounds(this.world.grid, position.x, position.y)) {
        this.drawTile(tileIndex(this.world.grid, position.x, position.y));
      }
    }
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

    for (const area of getEnclosedAreas(this.world)) {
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

  public drawGhost(positions: readonly TilePosition[], ok: boolean): void {
    this.ghostGraphics.clear();
    const colour = ok ? COLOURS.validGhost : COLOURS.invalidGhost;
    for (const position of positions) {
      if (!isInBounds(this.world.grid, position.x, position.y)) {
        continue;
      }
      this.ghostGraphics
        .rect(
          position.x * TILE_SIZE_PX + 1,
          position.y * TILE_SIZE_PX + 1,
          TILE_SIZE_PX - 2,
          TILE_SIZE_PX - 2,
        )
        .fill({ color: colour, alpha: 0.36 });
    }
  }

  public clearGhost(): void {
    this.ghostGraphics.clear();
  }

  public destroy(): void {
    this.app.destroy(true, true);
  }

  private drawTile(index: number): void {
    const tile = this.world.grid.tiles[index];
    const graphics = this.tileGraphics[index];
    if (tile === undefined || graphics === undefined) {
      return;
    }

    let colour = tile.floor === 'indoor' ? COLOURS.indoor : COLOURS.ground;
    if (tile.structure === 'wall') {
      colour = COLOURS.wall;
    } else if (tile.structure === 'door') {
      colour = COLOURS.door;
    }

    graphics.clear();
    graphics.rect(0, 0, TILE_SIZE_PX, TILE_SIZE_PX).fill(colour);
  }

  private redrawGrid(): void {
    const widthPx = this.plotWidthPx;
    const heightPx = this.plotHeightPx;
    this.gridGraphics.clear();
    for (let x = 0; x <= this.world.grid.width; x += 1) {
      this.gridGraphics.moveTo(x * TILE_SIZE_PX, 0).lineTo(x * TILE_SIZE_PX, heightPx);
    }
    for (let y = 0; y <= this.world.grid.height; y += 1) {
      this.gridGraphics.moveTo(0, y * TILE_SIZE_PX).lineTo(widthPx, y * TILE_SIZE_PX);
    }

    const zoom = Number.isFinite(this.gridZoom) && this.gridZoom > 0 ? this.gridZoom : 1;
    this.gridGraphics.stroke({ color: COLOURS.grid, width: 1.5 / zoom, alpha: 0.32 });
  }
}
