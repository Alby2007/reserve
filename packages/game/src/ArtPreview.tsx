import { useEffect, useRef, useState } from 'react';

import { readArtChoices, writeArtChoices, type ArtChoices } from './artState';

import { WALL_AUTOTILE_CELLS, tilesetCellSource, TILESET_CELL_ART_PX } from './artFormat';
import {
  findObjectSprite,
  floorBlockFor,
  loadArtCatalog,
  PEOPLE_ROLES,
  SHEET_LABELS,
  type ArtCatalog,
} from './artCatalog';
import { PEOPLE_PICK_ROLES, peoplePickSource, type PeoplePick } from './peopleArt';

const CHECKER = 'repeating-conic-gradient(#b8b8b8 0% 25%, #e8e8e8 0% 50%) 0 0 / 16px 16px';

const GROUND_NAMES = ['Grass', 'Dirt', 'PavingStone'];
const FLOOR_NAMES = ['WoodenFloor', 'MarbleTiles', 'CeramicFloor', 'ConcreteFloor', 'BlueCarpet'];
const WALL_NAMES = ['BrickWall', 'BurgundyWall', 'NewTiledWall', 'ArtDecoWall'];

const FURNITURE: ReadonlyArray<{ group: string; names: readonly string[] }> = [
  { group: 'Counter', names: ['d_ShopCounter', 'd_DisplayCounter'] },
  { group: 'Desk', names: ['OfficeDesk', 'OakDesk', 'd_SmallTable'] },
  { group: 'Chair', names: ['OfficeChair', 'SwivelChair', 'd_LeatherChair', 'd_DiningChair'] },
  { group: 'Filing cabinet', names: ['FilingCabinet', 'd_FilingCabinetFancy'] },
  { group: 'Safe stand-in', names: ['GuardLocker', 'd_ChestOfDrawers', 'd_Crate2'] },
  {
    group: 'Doors',
    names: ['Door', 'StaffDoor', 'JailDoor', 'd_VisitorDoor', 'd_SecureDoor', 'd_KeycardDoor'],
  },
];

function drawCheckerMissing(canvas: HTMLCanvasElement, message: string): void {
  const context = canvas.getContext('2d');
  if (context === null) return;
  canvas.width = 320;
  canvas.height = 48;
  context.fillStyle = '#fff0f0';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#a00000';
  context.font = '12px sans-serif';
  context.fillText(message, 8, 28);
}

/** Tiled patch of a floor area block, cells chosen by position modulo. */
function FloorPatch(props: { catalog: ArtCatalog; name: string }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const result = floorBlockFor(props.catalog, props.name);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    if (!('block' in result) || props.catalog.tileset === null) {
      drawCheckerMissing(canvas, 'error' in result ? result.error : 'not available');
      return;
    }
    const { block } = result;
    const cols = 6;
    const rows = 4;
    canvas.width = cols * TILESET_CELL_ART_PX;
    canvas.height = rows * TILESET_CELL_ART_PX;
    const context = canvas.getContext('2d');
    if (context === null) return;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const cellX = block.cellX + (x % block.width);
        const cellY = block.cellY + (y % block.height);
        const source = tilesetCellSource(cellX, cellY);
        context.drawImage(
          props.catalog.tileset,
          source.x,
          source.y,
          TILESET_CELL_ART_PX,
          TILESET_CELL_ART_PX,
          x * TILESET_CELL_ART_PX,
          y * TILESET_CELL_ART_PX,
          TILESET_CELL_ART_PX,
          TILESET_CELL_ART_PX,
        );
      }
    }
  }, [props.catalog, props.name]);
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>{props.name}</figcaption>
    </figure>
  );
}

/** Raw wall autotile block with column/row labels. */
function WallBlock(props: { catalog: ArtCatalog; name: string }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const material = props.catalog.materials.find((candidate) => candidate.name === props.name);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const sprite0 = material?.sprites[0];
    if (material === undefined || sprite0 === undefined || props.catalog.tileset === null) {
      drawCheckerMissing(
        canvas,
        material === undefined ? `${props.name} not in the list files` : 'tileset not loaded',
      );
      return;
    }
    const cols = 7;
    const rows = 4;
    const scale = 1;
    canvas.width = cols * 64 * scale + 90;
    canvas.height = rows * 64 * scale + 24;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.fillStyle = '#333';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = '11px monospace';
    for (let col = 0; col < cols; col += 1) {
      context.fillStyle = '#ff0';
      context.fillText(`c${col}`, col * 64 + 26, 12);
    }
    for (let row = 0; row < rows; row += 1) {
      context.fillStyle = '#ff0';
      context.fillText(`r${row}`, cols * 64 + 4, row * 64 + 36 + 16);
    }
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const source = tilesetCellSource(sprite0.cellX + col, sprite0.cellY + row);
        context.drawImage(
          props.catalog.tileset,
          source.x,
          source.y,
          64,
          64,
          col * 64,
          row * 64 + 16,
          64,
          64,
        );
        context.strokeStyle = 'rgba(255,0,0,0.5)';
        context.strokeRect(col * 64 + 0.5, row * 64 + 16.5, 63, 63);
      }
    }
  }, [props.catalog, props.name, material]);
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>{props.name} raw autotile block</figcaption>
    </figure>
  );
}

/** Wall test layout: posts, runs, corners, junctions, cross, caps, solid blocks, edges, doors. */
function WallTestLayout(props: { catalog: ArtCatalog; name: string }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const material = props.catalog.materials.find((candidate) => candidate.name === props.name);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const sprite0 = material?.sprites[0];
    if (material === undefined || sprite0 === undefined || props.catalog.tileset === null) {
      drawCheckerMissing(canvas, 'not available');
      return;
    }
    // Layout grid of wall presence; door tiles count as wall. 24 x 16.
    const W = 26;
    const H = 17;
    const wall: boolean[][] = Array.from({ length: H }, () => Array<boolean>(W).fill(false));
    const set = (x: number, y: number) => {
      if (x >= 0 && x < W && y >= 0 && y < H) wall[y]![x] = true;
    };
    // single post
    set(1, 1);
    // straight horizontal run
    for (let x = 4; x <= 8; x += 1) set(x, 1);
    // straight vertical run
    for (let y = 1; y <= 5; y += 1) set(11, y);
    // corners: small rectangle 13..16 x 1..4
    for (let x = 13; x <= 16; x += 1) {
      set(x, 1);
      set(x, 4);
    }
    for (let y = 1; y <= 4; y += 1) {
      set(13, y);
      set(16, y);
    }
    // T junctions: plus-ish shapes missing one arm each
    // cross at (19,4)
    set(19, 4);
    set(18, 4);
    set(20, 4);
    set(19, 3);
    set(19, 5);
    // T missing north at (23,4)
    set(23, 4);
    set(22, 4);
    set(24, 4);
    set(23, 5);
    // T missing south at (19,8)
    set(19, 8);
    set(18, 8);
    set(20, 8);
    set(19, 7);
    // T missing east at (23,8)
    set(23, 8);
    set(22, 8);
    set(23, 7);
    set(23, 9);
    // T missing west at (19,11)
    set(19, 11);
    set(20, 11);
    set(19, 10);
    set(19, 12);
    // end caps
    set(1, 4);
    set(1, 5); // vertical run ending both ways
    set(3, 4);
    // solid 2x2 block
    set(5, 7);
    set(6, 7);
    set(5, 8);
    set(6, 8);
    // solid 3x3 block
    for (let x = 9; x <= 11; x += 1) for (let y = 7; y <= 9; y += 1) set(x, y);
    // plot-edge wall (top row of the layout)
    for (let x = 0; x <= 7; x += 1) set(x, 13);
    // door in a wall both ways: horizontal wall with door, vertical wall with door
    for (let x = 13; x <= 17; x += 1) set(x, 13);
    for (let y = 10; y <= 14; y += 1) set(25, y);

    canvas.width = W * 64;
    canvas.height = H * 64;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.fillStyle = '#204020';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (!wall[y]![x]) continue;
        let mask = 0;
        if (y > 0 && wall[y - 1]![x]) mask |= 1;
        if (x < W - 1 && wall[y]![x + 1]) mask |= 2;
        if (y < H - 1 && wall[y + 1]![x]) mask |= 4;
        if (x > 0 && wall[y]![x - 1]) mask |= 8;
        const cell = WALL_AUTOTILE_CELLS[mask] ?? WALL_AUTOTILE_CELLS[0]!;
        const source = tilesetCellSource(sprite0.cellX + cell.col, sprite0.cellY + cell.row);
        context.drawImage(
          props.catalog.tileset,
          source.x,
          source.y,
          64,
          64,
          x * 64,
          y * 64,
          64,
          64,
        );
      }
    }
  }, [props.catalog, props.name, material]);
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>{props.name} test layout</figcaption>
    </figure>
  );
}

/** Furniture/door sprite: base rectangle and a wider crop with the base outlined. */
function ObjectSprite(props: { catalog: ArtCatalog; name: string }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const resolution = findObjectSprite(props.catalog, props.name);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    if (resolution === null) {
      drawCheckerMissing(canvas, `${props.name}: not in any spritebank`);
      return;
    }
    const image = props.catalog.sheets[resolution.sheet];
    if (image === null) {
      drawCheckerMissing(canvas, `${props.name}: sheet not loaded`);
      return;
    }
    if (!resolution.insideSheet) {
      drawCheckerMissing(
        canvas,
        `${props.name}: rect (${resolution.rect.x},${resolution.rect.y} ${resolution.rect.w}x${resolution.rect.h}) outside ${resolution.sheetWidth}x${resolution.sheetHeight}`,
      );
      return;
    }
    const { rect } = resolution;
    // wider crop: one sprite-height around, base outlined in red.
    const marginX = Math.max(rect.w, 32);
    const marginY = Math.max(rect.h, 32);
    const cropX = Math.max(0, rect.x - marginX);
    const cropY = Math.max(0, rect.y - marginY);
    const cropW = Math.min(image.naturalWidth - cropX, rect.w + marginX * 2);
    const cropH = Math.min(image.naturalHeight - cropY, rect.h + marginY * 2);
    canvas.width = cropW;
    canvas.height = cropH;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.imageSmoothingEnabled = false;
    context.drawImage(image, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    context.strokeStyle = 'red';
    context.lineWidth = 1;
    context.strokeRect(rect.x - cropX + 0.5, rect.y - cropY + 0.5, rect.w - 1, rect.h - 1);
  }, [props.catalog, props.name, resolution]);
  if (resolution === null) {
    return (
      <figure className="art-figure">
        <canvas ref={ref} style={{ background: CHECKER }} />
        <figcaption>{props.name}: not available — not in any spritebank</figcaption>
      </figure>
    );
  }
  const tilesW = resolution.entry.w / 2;
  const tilesH = resolution.entry.h / 2;
  const status = resolution.insideSheet ? '' : ' — not available: outside the sheet';
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>
        {props.name} — {SHEET_LABELS[resolution.sheet]}, {tilesW}x{tilesH} tiles, base{' '}
        {resolution.rect.w}x{resolution.rect.h}px at {resolution.rect.x},{resolution.rect.y}{' '}
        RotateType {resolution.entry.rotateType}
        {status}
      </figcaption>
    </figure>
  );
}

/** People sheet cut into 64x64 cells with row/column numbers. */
function PersonSheet(props: { catalog: ArtCatalog; role: string }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const image = props.catalog.people[props.role];
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    if (image === null || image === undefined) {
      drawCheckerMissing(canvas, `default_${props.role}.png not available`);
      return;
    }
    const cols = Math.floor(image.naturalWidth / 64);
    const rows = Math.floor(image.naturalHeight / 64);
    canvas.width = cols * 64 + 60;
    canvas.height = rows * 64 + 20;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.font = '11px monospace';
    for (let col = 0; col < cols; col += 1) {
      context.fillStyle = '#ff0';
      context.fillText(`c${col}`, col * 64 + 24, 12);
    }
    for (let row = 0; row < rows; row += 1) {
      context.fillStyle = '#ff0';
      context.fillText(`r${row}`, cols * 64 + 4, row * 64 + 36 + 16);
    }
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        context.drawImage(image, col * 64, row * 64, 64, 64, col * 64, row * 64 + 16, 64, 64);
        context.strokeStyle = 'rgba(255,0,0,0.4)';
        context.strokeRect(col * 64 + 0.5, row * 64 + 16.5, 63, 63);
      }
    }
  }, [props.catalog, props.role, image]);
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>default_{props.role}.png</figcaption>
    </figure>
  );
}

const GROUND_OPTIONS = ['Grass', 'Dirt', 'PavingStone'];
const FLOOR_OPTIONS = ['WoodenFloor', 'MarbleTiles', 'CeramicFloor', 'ConcreteFloor', 'BlueCarpet'];
const WALL_OPTIONS = ['BrickWall', 'BurgundyWall', 'NewTiledWall', 'ArtDecoWall'];

function ChoiceSelect(props: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <label className="art-choice">
      {props.label}{' '}
      <select value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        {props.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

const FRAME_LABELS = ['front', 'back', 'side', 'front (alt expression)'];

/** One pick's four frames in a row, labelled, for the facing check. */
function PeoplePickFrames(props: {
  catalog: ArtCatalog;
  role: string;
  pickIndex: number;
  pick: PeoplePick;
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const picks = props.catalog.peoplePicks;
  const source = picks !== null ? peoplePickSource(picks, props.pick) : null;
  const image = source !== null ? (props.catalog.peopleSheets[source.sheet] ?? null) : null;
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null || image === null || picks === null || source === null) return;
    const scale = 2;
    const frame = picks.cellPx;
    canvas.width = frame * scale * picks.frames;
    canvas.height = frame * scale + 16;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.imageSmoothingEnabled = false;
    for (let index = 0; index < picks.frames; index += 1) {
      context.drawImage(
        image,
        source.xPx + index * frame,
        source.yPx,
        frame,
        frame,
        index * frame * scale,
        16,
        frame * scale,
        frame * scale,
      );
      context.fillStyle = '#ff0';
      context.font = '11px monospace';
      context.fillText(FRAME_LABELS[index] ?? `frame ${index}`, index * frame * scale + 2, 12);
    }
  }, [image, picks, source, props.pick]);
  return (
    <figure className="art-figure">
      <canvas ref={ref} style={{ background: CHECKER }} />
      <figcaption>
        {props.role} pick {props.pickIndex}
      </figcaption>
    </figure>
  );
}

export function ArtPreview(): React.JSX.Element {
  const [catalog, setCatalog] = useState<ArtCatalog | null>(null);
  const [choices, setChoices] = useState<ArtChoices>(readArtChoices());
  useEffect(() => {
    let cancelled = false;
    void loadArtCatalog().then((result) => {
      if (!cancelled) setCatalog(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (catalog === null) {
    return <div className="art-preview">Loading local art…</div>;
  }
  if (!catalog.folderPresent) {
    return (
      <div className="art-preview">
        <h1>Local art preview</h1>
        <p>
          The local art folder is missing or nothing in it could be loaded. Expected folder:
          .artifacts/prison-architect-assets/main/data. The game falls back to flat colours.
        </p>
      </div>
    );
  }

  const peoplePicks = catalog.peoplePicks;

  const updateChoice = (key: keyof ArtChoices, value: string): void => {
    const next = { ...choices, [key]: value };
    setChoices(next);
    writeArtChoices(next);
  };

  return (
    <div className="art-preview">
      <h1>Local art preview</h1>
      <div className="art-choices">
        <ChoiceSelect
          label="Ground"
          value={choices.ground}
          options={GROUND_OPTIONS}
          onChange={(value) => updateChoice('ground', value)}
        />
        <ChoiceSelect
          label="Indoor floor"
          value={choices.indoor}
          options={FLOOR_OPTIONS}
          onChange={(value) => updateChoice('indoor', value)}
        />
        <ChoiceSelect
          label="Wall"
          value={choices.wall}
          options={WALL_OPTIONS}
          onChange={(value) => updateChoice('wall', value)}
        />
        <span className="art-choice-note">The game uses this choice on its next load.</span>
      </div>
      {catalog.missingFiles.length > 0 && (
        <p className="art-warning">Missing files: {catalog.missingFiles.join(', ')}</p>
      )}

      <h2>1. Ground and indoor floors</h2>
      <h3>Ground</h3>
      <div className="art-row">
        {GROUND_NAMES.map((name) => (
          <FloorPatch key={name} catalog={catalog} name={name} />
        ))}
      </div>
      <h3>Indoor floors</h3>
      <div className="art-row">
        {FLOOR_NAMES.map((name) => (
          <FloorPatch key={name} catalog={catalog} name={name} />
        ))}
      </div>

      <h2>2. Walls</h2>
      {WALL_NAMES.map((name) => (
        <div key={name}>
          <WallBlock catalog={catalog} name={name} />
          <WallTestLayout catalog={catalog} name={name} />
        </div>
      ))}

      <h2>3. Furniture and doors (preview only)</h2>
      {FURNITURE.map((group) => (
        <div key={group.group}>
          <h3>{group.group}</h3>
          <div className="art-row art-row-wrap">
            {group.names.map((name) => (
              <ObjectSprite key={name} catalog={catalog} name={name} />
            ))}
          </div>
        </div>
      ))}

      <h2>4. People</h2>
      <div className="art-row art-row-wrap">
        {PEOPLE_ROLES.map((role) => (
          <PersonSheet key={role} catalog={catalog} role={role} />
        ))}
      </div>

      <h2>5. People picks (facing check)</h2>
      {peoplePicks === null ? (
        <p className="art-warning">
          people.png or the picks file is not available; the game uses flat circles for people.
        </p>
      ) : (
        PEOPLE_PICK_ROLES.filter(
          // The legacy single customer list is a fallback only: once it has no
          // entries there is nothing to check, so the group simply disappears.
          (role) => role !== 'customer' || peoplePicks.roles.customer.length > 0,
        ).map((role) => (
          <div key={role}>
            <h3>
              {role}
              {role === 'customer' ? ' (legacy fallback)' : ''}
            </h3>
            <div className="art-row art-row-wrap">
              {peoplePicks.roles[role].length === 0 && (
                <span className="art-choice-note">no picks — check the picks file</span>
              )}
              {peoplePicks.roles[role].map((pick, index) => (
                <PeoplePickFrames
                  key={index}
                  catalog={catalog}
                  role={role}
                  pickIndex={index}
                  pick={pick}
                />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
