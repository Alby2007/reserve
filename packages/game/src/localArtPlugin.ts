import { createReadStream, existsSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';

import type { Plugin } from 'vite';

/**
 * Dev-server-only plugin serving an exact allow-list of files from the
 * owner's local Prison Architect data folder under /local-art/. The folder
 * is treated as read-only; nothing is copied into the build. There is no
 * directory listing and no path is built from the request: the URL must be
 * exactly `/local-art/<key>` for one of the keys below.
 */

const PEOPLE_ROLES = [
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

const PLAIN_FILES = [
  'tilesetpadded.png',
  'materials.txt',
  'materials_dlc.txt',
  'objects.png',
  'objects.spritebank',
  'objectsTexture_d11.png',
  'objects_d11.spritebank',
  'objects_d11_2.png',
  'objects_d11_2.spritebank',
  'people.png',
] as const;

const ALLOWED: ReadonlyMap<string, string> = new Map(
  [
    ...PLAIN_FILES.map((file) => [file, file] as const),
    ...PEOPLE_ROLES.map(
      (role) =>
        [
          `sprite_replacement/default/default_${role}.png`,
          `sprite_replacement/default/default_${role}.png`,
        ] as const,
    ),
  ].map(([key, file]) => [key, file]),
);

/**
 * Keys served from the .artifacts folder itself rather than the data folder.
 * The picks file is owner-local and gitignored; it is still served read-only
 * by exact key with no path building.
 */
const ARTIFACTS_FILES: ReadonlyMap<string, string> = new Map([
  ['people-picks.json', 'people-picks.json'],
]);

const CONTENT_TYPES: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.spritebank': 'text/plain; charset=utf-8',
};

function contentTypeFor(file: string): string {
  const dot = file.lastIndexOf('.');
  return CONTENT_TYPES[file.slice(dot)] ?? 'application/octet-stream';
}

function findDataDir(): string | null {
  // The dev server runs in packages/game; vite may bundle this config file to
  // a temp location, so resolve by walking up from the working directory
  // rather than from import.meta.url.
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(dir, '.artifacts', 'prison-architect-assets', 'main', 'data');
    if (existsSync(candidate)) return candidate;
    const parent = join(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function findArtifactsDir(): string | null {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(dir, '.artifacts');
    if (existsSync(candidate)) return candidate;
    const parent = join(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function notFound(response: ServerResponse, message: string): void {
  response.statusCode = 404;
  response.end(message);
}

export function localArtPlugin(): Plugin {
  const dataDir = findDataDir();
  const artifactsDir = findArtifactsDir();
  return {
    name: 'reserve-local-art',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = (request.url ?? '').split('?')[0] ?? '';
        if (!url.startsWith('/local-art/')) {
          next();
          return;
        }
        let key: string;
        try {
          key = decodeURIComponent(url.slice('/local-art/'.length));
        } catch {
          // A malformed percent sequence is a bad request path, not a server
          // error: answer 404 like any other non-allow-listed key.
          notFound(response, 'malformed local art url');
          return;
        }
        const file = ALLOWED.get(key);
        const artifactsFile = ARTIFACTS_FILES.get(key);
        if (file === undefined && artifactsFile === undefined) {
          notFound(response, 'not in the local art allow-list');
          return;
        }
        const baseDir = file !== undefined ? dataDir : artifactsDir;
        const leaf = file ?? artifactsFile ?? '';
        if (baseDir === null) {
          notFound(response, 'local art folder not present');
          return;
        }
        const fullPath = join(baseDir, leaf);
        if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
          notFound(response, 'local art file not present');
          return;
        }
        response.setHeader('content-type', contentTypeFor(leaf));
        response.setHeader('cache-control', 'no-cache');
        createReadStream(fullPath).pipe(response);
      });
    },
  };
}

/** Allow-list keys, shared with the preview page (never contents). */
export const LOCAL_ART_KEYS = [...ALLOWED.keys()];
export const LOCAL_ART_PEOPLE_ROLES = PEOPLE_ROLES;
