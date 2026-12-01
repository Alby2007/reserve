import type { RoomType } from './world.js';

export interface RoomRequirementDefinition {
  code: string;
  text: string;
  roomType: RoomType | 'all';
}

/** Minimum zoned interior tile counts shared by requirement definitions and evaluation. */
export const ROOM_MINIMUM_INTERIOR_TILES: Record<RoomType, number> = {
  'banking-hall': 20,
  vault: 6,
  office: 16,
};

/** Requirement wording and ordering live here so UI and evaluation share one source. */
export const ROOM_REQUIREMENT_DEFINITIONS: readonly RoomRequirementDefinition[] = [
  {
    roomType: 'all',
    code: 'room-enclosed',
    text: 'The room is enclosed; no wall or door is missing.',
  },
  {
    roomType: 'all',
    code: 'fills-enclosed-area',
    text: 'The room fills its whole enclosed area.',
  },
  { roomType: 'all', code: 'fully-floored', text: 'Every room tile is fully floored.' },
  {
    roomType: 'all',
    code: 'inside-foundation',
    text: 'The room is within a building foundation.',
  },
  {
    roomType: 'banking-hall',
    code: 'banking-hall-minimum-area',
    text: `The room has an area of at least ${ROOM_MINIMUM_INTERIOR_TILES['banking-hall']} interior tiles.`,
  },
  {
    roomType: 'vault',
    code: 'vault-minimum-area',
    text: `The room has an area of at least ${ROOM_MINIMUM_INTERIOR_TILES['vault']} interior tiles.`,
  },
  {
    roomType: 'office',
    code: 'office-minimum-area',
    text: `The room has an area of at least ${ROOM_MINIMUM_INTERIOR_TILES['office']} interior tiles.`,
  },
  {
    roomType: 'all',
    code: 'required-items-reachable',
    text: 'At least one of each required item is reachable from outside.',
  },
  {
    roomType: 'banking-hall',
    code: 'plain-door-outside',
    text: 'A plain door leads directly outside.',
  },
  {
    roomType: 'banking-hall',
    code: 'teller-counter-present',
    text: 'The room contains a teller counter.',
  },
  {
    roomType: 'banking-hall',
    code: 'counter-sides-inside',
    text: 'Both sides of a teller counter are inside the room and reachable.',
  },
  {
    roomType: 'banking-hall',
    code: 'counter-chair-staff-side',
    text: 'A chair is on the staff side of a teller counter.',
  },
  {
    roomType: 'banking-hall',
    code: 'single-counter-complete',
    text: 'One counter must meet all the counter requirements.',
  },
  { roomType: 'vault', code: 'vault-door-present', text: 'The room has a vault door.' },
  { roomType: 'vault', code: 'no-plain-door', text: 'The room has no plain door.' },
  {
    roomType: 'vault',
    code: 'no-door-outside',
    text: 'No door leads directly outside.',
  },
  { roomType: 'vault', code: 'safe-present', text: 'The room contains a safe.' },
  { roomType: 'office', code: 'door-present', text: 'The room has a door.' },
  { roomType: 'office', code: 'desk-present', text: 'The room contains a desk.' },
  { roomType: 'office', code: 'chair-present', text: 'The room contains a chair.' },
  {
    roomType: 'office',
    code: 'office-chair-next-to-desk',
    text: 'A reachable chair is orthogonally next to a reachable desk.',
  },
  {
    roomType: 'office',
    code: 'filing-cabinet-present',
    text: 'The room contains a filing cabinet.',
  },
];

export function requirementDefinitionsFor(
  roomType: RoomType,
): readonly RoomRequirementDefinition[] {
  return ROOM_REQUIREMENT_DEFINITIONS.filter(
    (definition) => definition.roomType === 'all' || definition.roomType === roomType,
  );
}
