import {
  areaFloorBlock,
  parseMaterials,
  parseSpritebank,
  spritebankSourceRect,
  type AreaFloorBlock,
  type MaterialEntry,
  type SpritebankEntry,
} from './artFormat';
import { parsePeoplePicks, PEOPLE_PICK_SHEETS, type PeoplePicks } from './peopleArt';

/**
 * Browser-side loader for the owner's local art, served by the dev-only vite
 * plugin under /local-art/. Everything degrades gracefully: missing folder,
 * missing files, missing sprite names and out-of-sheet rectangles are all
 * reported as unavailable rather than throwing.
 */

export type SheetId = 'objects' | 'objects_d11' | 'objects_d11_2';

export interface ObjectSpriteResolution {
  readonly entry: SpritebankEntry;
  readonly sheet: SheetId;
  readonly rect: { x: number; y: number; w: number; h: number };
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  readonly insideSheet: boolean;
}

export interface ArtCatalog {
  readonly folderPresent: boolean;
  readonly tileset: HTMLImageElement | null;
  readonly sheets: Readonly<Record<SheetId, HTMLImageElement | null>>;
  readonly materials: readonly MaterialEntry[];
  readonly spritebanks: Readonly<Record<SheetId, readonly SpritebankEntry[]>>;
  readonly missingFiles: readonly string[];
  readonly people: Readonly<Record<string, HTMLImageElement | null>>;
  /**
   * Every sheet the picks file can draw from, keyed by file name: people.png
   * always, plus each additional sheet any kept pick names, loaded once. A
   * sheet that fails to load is present with null. Pick consumers resolve
   * their sheet through this map rather than assuming people.png.
   */
  readonly peopleSheets: Readonly<Record<string, HTMLImageElement | null>>;
  readonly peoplePicks: PeoplePicks | null;
}

export const PEOPLE_ROLES = [
  'Accountant',
  'Lawyer',
  'Teacher',
  'Shrink',
  'Doctor',
  'Chef',
  'Farmer',
  'Gardener',
  'Janitor',
  'Foreman',
  'Workman',
  'Warden',
  'Chief',
  'Guard',
  'Prisoner',
  'PrisonerFemale',
] as const;

async function fetchText(path: string): Promise<string | null> {
  try {
    const response = await fetch(path);
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

function loadImage(path: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = path;
  });
}

/** True when a tileset image loaded but is suspiciously small. */
function imageSize(image: HTMLImageElement | null): { w: number; h: number } | null {
  if (image === null || image.naturalWidth === 0) return null;
  return { w: image.naturalWidth, h: image.naturalHeight };
}

export async function loadArtCatalog(): Promise<ArtCatalog> {
  const [tileset, objectsImg, d11Img, d112Img, materialsText, materialsDlcText, ...peopleImages] =
    await Promise.all([
      loadImage('/local-art/tilesetpadded.png'),
      loadImage('/local-art/objects.png'),
      loadImage('/local-art/objectsTexture_d11.png'),
      loadImage('/local-art/objects_d11_2.png'),
      fetchText('/local-art/materials.txt'),
      fetchText('/local-art/materials_dlc.txt'),
      ...PEOPLE_ROLES.map((role) =>
        loadImage(`/local-art/sprite_replacement/default/default_${role}.png`),
      ),
    ]);

  const peoplePicksText = await fetchText('/local-art/people-picks.json');
  const peoplePicks = parsePeoplePicks(peoplePicksText);
  // people.png always loads — cell picks address it — plus each extra sheet a
  // pixel pick names, once per sheet, under the same /local-art/ exact-key
  // serving as everything else. Sheets the parser dropped never get here: a
  // pick naming one is already gone.
  const pickSheetNames = new Set<string>(['people.png']);
  if (peoplePicks !== null) {
    // Cell picks address the file's declared sheet — people.png in practice —
    // so make sure that sheet is loaded too rather than assuming it. Only the
    // served sheets are loadable; anything else would be a pointless 404.
    if (peoplePicks.sheet in PEOPLE_PICK_SHEETS) pickSheetNames.add(peoplePicks.sheet);
    for (const role of Object.values(peoplePicks.roles)) {
      for (const pick of role) {
        if ('sheet' in pick) pickSheetNames.add(pick.sheet);
      }
    }
  }
  const sheetNames = [...pickSheetNames];
  const sheetImages = await Promise.all(sheetNames.map((name) => loadImage(`/local-art/${name}`)));
  const peopleSheets: Record<string, HTMLImageElement | null> = {};
  sheetNames.forEach((name, index) => {
    peopleSheets[name] = sheetImages[index] ?? null;
  });

  const bankTexts = await Promise.all([
    fetchText('/local-art/objects.spritebank'),
    fetchText('/local-art/objects_d11.spritebank'),
    fetchText('/local-art/objects_d11_2.spritebank'),
  ]);

  const missingFiles: string[] = [];
  if (tileset === null) missingFiles.push('tilesetpadded.png');
  if (objectsImg === null) missingFiles.push('objects.png');
  if (d11Img === null) missingFiles.push('objectsTexture_d11.png');
  if (d112Img === null) missingFiles.push('objects_d11_2.png');
  if (materialsText === null) missingFiles.push('materials.txt');
  if (materialsDlcText === null) missingFiles.push('materials_dlc.txt');
  const bankNames = ['objects.spritebank', 'objects_d11.spritebank', 'objects_d11_2.spritebank'];
  bankTexts.forEach((text, index) => {
    if (text === null) missingFiles.push(bankNames[index] ?? '');
  });

  const materials: MaterialEntry[] = [];
  if (materialsText !== null) materials.push(...parseMaterials(materialsText));
  if (materialsDlcText !== null) materials.push(...parseMaterials(materialsDlcText));

  const people: Record<string, HTMLImageElement | null> = {};
  PEOPLE_ROLES.forEach((role, index) => {
    people[role] = peopleImages[index] ?? null;
  });

  const everythingMissing =
    tileset === null &&
    objectsImg === null &&
    d11Img === null &&
    d112Img === null &&
    materialsText === null &&
    materialsDlcText === null &&
    bankTexts.every((text) => text === null) &&
    peopleImages.every((image) => image === null);

  return {
    folderPresent: !everythingMissing,
    tileset,
    sheets: { objects: objectsImg, objects_d11: d11Img, objects_d11_2: d112Img },
    materials,
    spritebanks: {
      objects: bankTexts[0] !== null ? parseSpritebank(bankTexts[0]) : [],
      objects_d11: bankTexts[1] !== null ? parseSpritebank(bankTexts[1]) : [],
      objects_d11_2: bankTexts[2] !== null ? parseSpritebank(bankTexts[2]) : [],
    },
    missingFiles,
    people,
    peopleSheets,
    peoplePicks,
  };
}

export function findMaterial(
  catalog: ArtCatalog,
  name: string,
): { material: MaterialEntry; available: true } | { material: null; available: false } {
  const material = catalog.materials.find((candidate) => candidate.name === name);
  if (material === undefined) return { material: null, available: false };
  return { material, available: true };
}

/** Resolve the floor area block for a material, or explain why it cannot. */
export function floorBlockFor(
  catalog: ArtCatalog,
  name: string,
): { block: AreaFloorBlock } | { error: string } {
  const found = findMaterial(catalog, name);
  if (!found.available) return { error: `material ${name} not in the list files` };
  const block = areaFloorBlock(found.material);
  if (block === null) return { error: `material ${name} has no area floor block` };
  if (catalog.tileset === null) return { error: 'tilesetpadded.png not loaded' };
  const size = imageSize(catalog.tileset);
  if (size !== null) {
    const maxCellX = Math.floor(size.w / 72);
    const maxCellY = Math.floor(size.h / 72);
    if (
      block.cellX + block.width > maxCellX ||
      block.cellY + block.height > maxCellY ||
      block.width <= 0 ||
      block.height <= 0
    ) {
      return {
        error: `block ${block.cellX},${block.cellY} ${block.width}x${block.height} is outside the sheet`,
      };
    }
  }
  return { block };
}

/** Resolve a spritebank object sprite by name across the three sheets. */
export function findObjectSprite(catalog: ArtCatalog, name: string): ObjectSpriteResolution | null {
  for (const sheet of ['objects', 'objects_d11', 'objects_d11_2'] as const) {
    const bank = catalog.spritebanks[sheet];
    const entry = bank.find((candidate) => candidate.name === name);
    if (entry === undefined) continue;
    const image = catalog.sheets[sheet];
    const rect = spritebankSourceRect(entry);
    const size = imageSize(image);
    const insideSheet =
      size !== null &&
      rect.x >= 0 &&
      rect.y >= 0 &&
      rect.x + rect.w <= size.w &&
      rect.y + rect.h <= size.h;
    return {
      entry,
      sheet,
      rect,
      sheetWidth: size?.w ?? 0,
      sheetHeight: size?.h ?? 0,
      insideSheet,
    };
  }
  return null;
}

export const SHEET_LABELS: Record<SheetId, string> = {
  objects: 'objects.png',
  objects_d11: 'objectsTexture_d11.png',
  objects_d11_2: 'objects_d11_2.png',
};
