import {
  CHAIR_COST_PENCE,
  DESK_COST_PENCE,
  DOOR_COST_PREMIUM_PENCE,
  FILING_CABINET_COST_PENCE,
  FLOOR_COST_PENCE,
  formatMoney,
  toMoney,
  requirementDefinitionsFor,
  SAFE_COST_PENCE,
  TELLER_COUNTER_COST_PENCE,
  VAULT_DOOR_COST_PREMIUM_PENCE,
  WALL_COST_PENCE,
  type ItemFacing,
  type RoomType,
} from '@reserve/sim';

import type { BuildTool } from './gameController';

export interface BuildMenuEntry {
  tool: BuildTool;
  label: string;
  icon: string;
  description: string;
  /** Exact fixed cost text derived from exported sim constants, when the price is shape-independent. */
  costText?: string;
  /** Room entries render their live requirement definitions in the detail area. */
  roomType?: RoomType;
}

export interface BuildMenuSection {
  label: string;
  entries: BuildMenuEntry[];
}

export interface BuildMenuCategory {
  id: string;
  label: string;
  icon: string;
  sections: BuildMenuSection[];
}

function entry(
  tool: BuildTool,
  label: string,
  icon: string,
  description: string,
  extra: Partial<BuildMenuEntry> = {},
): BuildMenuEntry {
  return { tool, label, icon, description, ...extra };
}

export const BUILD_MENU: BuildMenuCategory[] = [
  {
    id: 'foundations',
    label: 'Foundations',
    icon: 'foundation',
    sections: [
      {
        label: 'Foundations',
        entries: [
          entry(
            'foundation',
            'Foundation',
            'foundation',
            'Creates a roofed building pad with floor and perimeter walls. The exact cost depends on the rectangle size and any existing construction underneath.',
          ),
        ],
      },
    ],
  },
  {
    id: 'walls-doors',
    label: 'Walls & Doors',
    icon: 'wall',
    sections: [
      {
        label: 'Walls',
        entries: [
          entry(
            'wall',
            'Wall',
            'wall',
            'Builds a straight line of wall tiles. Walls drawn by hand never create a building by themselves.',
            { costText: `${formatMoney(toMoney(WALL_COST_PENCE))} per tile` },
          ),
        ],
      },
      {
        label: 'Doors',
        entries: [
          entry(
            'door',
            'Door',
            'door',
            'A premium applied to a suitable existing wall tile, letting customers and staff pass.',
            { costText: `${formatMoney(toMoney(DOOR_COST_PREMIUM_PENCE))} on top of the wall` },
          ),
          entry(
            'vault-door',
            'Vault door',
            'vault-door',
            'A premium applied to a suitable existing wall tile. Only staff may pass; required for vaults.',
            {
              costText: `${formatMoney(toMoney(VAULT_DOOR_COST_PREMIUM_PENCE))} on top of the wall`,
            },
          ),
        ],
      },
    ],
  },
  {
    id: 'flooring',
    label: 'Flooring',
    icon: 'paving',
    sections: [
      {
        label: 'Flooring',
        entries: [
          entry(
            'floor',
            'Paving',
            'paving',
            'Lays outdoor non-structural paving only. It does not create a building: rooms and items need a foundation.',
            { costText: `${formatMoney(toMoney(FLOOR_COST_PENCE))} per tile` },
          ),
        ],
      },
    ],
  },
  {
    id: 'rooms',
    label: 'Rooms',
    icon: 'room',
    sections: [
      {
        label: 'Assign',
        entries: [
          entry('room-banking-hall', 'Banking hall', 'counter', 'Zoning for customer service.', {
            roomType: 'banking-hall',
          }),
          entry('room-vault', 'Vault', 'safe', 'Zoning for secure cash storage.', {
            roomType: 'vault',
          }),
          entry('room-office', 'Office', 'desk', 'Zoning for records and loan work.', {
            roomType: 'office',
          }),
        ],
      },
      {
        label: 'Actions',
        entries: [
          entry(
            'room-clear',
            'Clear room',
            'clear',
            'Removes zoning from the connected room group containing the target tile.',
          ),
        ],
      },
    ],
  },
  {
    id: 'objects',
    label: 'Objects',
    icon: 'object',
    sections: [
      {
        label: 'Objects',
        entries: [
          entry(
            'item-teller-counter',
            'Teller counter',
            'counter',
            'Serves customers at the banking hall counter line.',
            { costText: formatMoney(toMoney(TELLER_COUNTER_COST_PENCE)) },
          ),
          entry(
            'item-chair',
            'Chair',
            'chair',
            'Seats staff and customers at desks and counters.',
            {
              costText: formatMoney(toMoney(CHAIR_COST_PENCE)),
            },
          ),
          entry('item-desk', 'Desk', 'desk', 'A two-tile workstation for office staff.', {
            costText: formatMoney(toMoney(DESK_COST_PENCE)),
          }),
          entry(
            'item-filing-cabinet',
            'Filing cabinet',
            'cabinet',
            'Records storage that adds account capacity in an office.',
            { costText: formatMoney(toMoney(FILING_CABINET_COST_PENCE)) },
          ),
          entry('item-safe', 'Safe', 'safe', 'Secure cash storage that adds vault capacity.', {
            costText: formatMoney(toMoney(SAFE_COST_PENCE)),
          }),
        ],
      },
    ],
  },
  {
    id: 'remove',
    label: 'Remove',
    icon: 'remove',
    sections: [
      {
        label: 'Remove',
        entries: [
          entry(
            'bulldoze',
            'Bulldoze',
            'bulldoze',
            'Destroys items, structures, floors, foundations and zoning in the dragged area, with no refund.',
          ),
          entry(
            'demolish',
            'Demolish',
            'demolish',
            'Removes walls and doors while preserving foundation, floor, items and zoning, with no refund.',
          ),
          entry(
            'sell',
            'Sell',
            'sell',
            'Sells one item, wall or door component for half its removed value, rounded down. Click-only.',
          ),
        ],
      },
    ],
  },
];

/** Every entry in menu order, flat. */
export function allMenuEntries(): BuildMenuEntry[] {
  return BUILD_MENU.flatMap((category) => category.sections.flatMap((section) => section.entries));
}

/** The category containing a tool, or null for non-menu states. */
export function categoryForTool(tool: BuildTool | null): BuildMenuCategory | null {
  if (tool === null) {
    return null;
  }
  for (const category of BUILD_MENU) {
    if (category.sections.some((section) => section.entries.some((e) => e.tool === tool))) {
      return category;
    }
  }
  return null;
}

export function entryForTool(tool: BuildTool): BuildMenuEntry | null {
  return allMenuEntries().find((e) => e.tool === tool) ?? null;
}

/**
 * The open category after clicking a category button: clicking the open category closes it,
 * clicking another switches to it, clicking a closed one opens it.
 */
export function nextOpenCategory(open: string | null, clicked: string): string | null {
  return open === clicked ? null : clicked;
}

/**
 * Whether the permanent room-area overlays (labels, validity ticks, tile tinting) render.
 * They appear exactly while the player is in the Rooms build menu or holds a Rooms tool —
 * the menu alone covers browsing, the tool check alone covers zoning after the flyout was
 * Escape-closed, and either one being true is "Rooms mode" for the player. Derived from the
 * menu data so future room entries count automatically; every other mode keeps a clean bank.
 */
export function roomOverlayVisible(openCategory: string | null, tool: BuildTool | null): boolean {
  return openCategory === 'rooms' || categoryForTool(tool)?.id === 'rooms';
}

/** Active-tool summary for the rail; item placement tools include facing and the rotate hint. */
export function activeToolSummary(tool: BuildTool | null, facing: ItemFacing): string {
  if (tool === null) {
    return 'Inspect';
  }
  const menuEntry = entryForTool(tool);
  if (menuEntry === null) {
    return tool;
  }
  if (tool.startsWith('item-')) {
    return `${menuEntry.label} — facing ${facing} (R)`;
  }
  if (tool === 'door' || tool === 'vault-door') {
    return `${menuEntry.label} — R rotates`;
  }
  return menuEntry.label;
}

export interface DetailModel {
  title: string;
  description: string;
  costText: string | null;
  requirements: string[] | null;
}

/** Detail-area model for an entry. Room entries render sim-exported requirement definitions. */
export function detailModelForEntry(menuEntry: BuildMenuEntry): DetailModel {
  return {
    title: menuEntry.label,
    description: menuEntry.description,
    costText: menuEntry.costText ?? null,
    requirements:
      menuEntry.roomType === undefined
        ? null
        : requirementDefinitionsFor(menuEntry.roomType).map((definition) => definition.text),
  };
}

/** The entry shown in the detail area: the hovered/focused one, else the first in the category. */
export function detailEntry(category: BuildMenuCategory, active: BuildTool | null): BuildMenuEntry {
  if (active !== null) {
    const found = category.sections
      .flatMap((section) => section.entries)
      .find((e) => e.tool === active);
    if (found !== undefined) {
      return found;
    }
  }
  const first = category.sections[0]?.entries[0];
  if (first === undefined) {
    throw new Error(`category ${category.id} has no entries`);
  }
  return first;
}

/**
 * Clicking a flyout entry selects its tool, or deselects into neutral inspect mode
 * when the entry is already active. The flyout itself is a persistent palette and
 * stays open either way.
 */
export function toggleToolSelection(
  current: BuildTool | null,
  clicked: BuildTool,
): BuildTool | null {
  return current === clicked ? null : clicked;
}
