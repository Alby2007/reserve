import { describe, expect, it } from 'vitest';

import {
  activeToolSummary,
  allMenuEntries,
  BUILD_MENU,
  categoryForTool,
  detailEntry,
  detailModelForEntry,
  nextOpenCategory,
} from '../packages/game/src/buildMenu';

describe('construction menu categories', () => {
  it('uses the exact permanent category order', () => {
    expect(BUILD_MENU.map((category) => category.label)).toEqual([
      'Foundations',
      'Walls & Doors',
      'Flooring',
      'Rooms',
      'Objects',
      'Remove',
    ]);
  });

  it('contains every current build tool exactly once in the correct category', () => {
    const tools = allMenuEntries().map((menuEntry) => menuEntry.tool);
    expect(new Set(tools).size).toBe(tools.length);
    const expected: Record<string, string[]> = {
      foundations: ['foundation'],
      'walls-doors': ['wall', 'door', 'vault-door'],
      flooring: ['floor'],
      rooms: ['room-banking-hall', 'room-vault', 'room-office', 'room-clear'],
      objects: [
        'item-teller-counter',
        'item-chair',
        'item-desk',
        'item-filing-cabinet',
        'item-safe',
      ],
      remove: ['bulldoze', 'demolish', 'sell'],
    };
    for (const category of BUILD_MENU) {
      expect(
        category.sections.flatMap((section) => section.entries.map((menuEntry) => menuEntry.tool)),
      ).toEqual(expected[category.id]);
    }
    expect(tools).toHaveLength(17);
  });

  it('labels the floor tool as Paving while keeping the floor tool id', () => {
    const paving = allMenuEntries().find((menuEntry) => menuEntry.tool === 'floor');
    expect(paving?.label).toBe('Paving');
  });

  it('has no forbidden placeholder categories or tabs', () => {
    const labels = BUILD_MENU.map((category) => category.label);
    for (const forbidden of [
      'Staff',
      'Utilities',
      'Quick Build',
      'Planning',
      'Logistics',
      'Deployment',
      'Intelligence',
      'Emergencies',
    ]) {
      expect(labels).not.toContain(forbidden);
    }
  });

  it('uses wall/door sections for Walls & Doors and assign/action sections for Rooms', () => {
    const wallsDoors = BUILD_MENU.find((category) => category.id === 'walls-doors');
    expect(wallsDoors?.sections.map((section) => section.label)).toEqual(['Walls', 'Doors']);
    expect(wallsDoors?.sections[0]?.entries.map((menuEntry) => menuEntry.label)).toEqual(['Wall']);
    expect(wallsDoors?.sections[1]?.entries.map((menuEntry) => menuEntry.label)).toEqual([
      'Door',
      'Vault door',
    ]);
    const rooms = BUILD_MENU.find((category) => category.id === 'rooms');
    expect(rooms?.sections.map((section) => section.label)).toEqual(['Assign', 'Actions']);
    expect(rooms?.sections[0]?.entries.map((menuEntry) => menuEntry.label)).toEqual([
      'Banking hall',
      'Vault',
      'Office',
    ]);
    expect(rooms?.sections[1]?.entries.map((menuEntry) => menuEntry.label)).toEqual(['Clear room']);
  });
});

describe('menu open/close state transitions', () => {
  it('opens a closed category, closes the open one and switches between categories', () => {
    expect(nextOpenCategory(null, 'flooring')).toBe('flooring');
    expect(nextOpenCategory('flooring', 'flooring')).toBeNull();
    expect(nextOpenCategory('flooring', 'objects')).toBe('objects');
    expect(nextOpenCategory(null, 'remove')).toBe('remove');
  });
});

describe('active tool state', () => {
  it('maps every tool back to its category for active highlighting', () => {
    expect(categoryForTool('wall')?.id).toBe('walls-doors');
    expect(categoryForTool('sell')?.id).toBe('remove');
    expect(categoryForTool('floor')?.id).toBe('flooring');
    expect(categoryForTool('item-desk')?.id).toBe('objects');
    expect(categoryForTool('room-clear')?.id).toBe('rooms');
    expect(categoryForTool('foundation')?.id).toBe('foundations');
  });

  it('produces the active tool summary with facing only for item placement tools', () => {
    expect(activeToolSummary('item-desk', 'north')).toBe('Desk — facing north (R)');
    expect(activeToolSummary('item-chair', 'east')).toBe('Chair — facing east (R)');
    expect(activeToolSummary('sell', 'north')).toBe('Sell');
    expect(activeToolSummary('floor', 'south')).toBe('Paving');
    expect(activeToolSummary('wall', 'west')).toBe('Wall');
  });
});

describe('flyout detail model', () => {
  it('shows the first category entry when nothing is hovered', () => {
    const remove = BUILD_MENU.find((category) => category.id === 'remove');
    if (remove === undefined) throw new Error('missing remove category');
    expect(detailEntry(remove, null).tool).toBe('bulldoze');
    expect(detailEntry(remove, 'sell').tool).toBe('sell');
  });

  it('derives fixed cost text from exported sim constants', () => {
    const paving = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'floor')!,
    );
    expect(paving.costText).toBe('£100.00 per tile');
    const wall = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'wall')!,
    );
    expect(wall.costText).toBe('£500.00 per tile');
    const desk = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'item-desk')!,
    );
    expect(desk.costText).toBe('£600.00');
  });

  it('renders room requirements from sim definitions without duplication', () => {
    const hall = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'room-banking-hall')!,
    );
    expect(hall.requirements).not.toBeNull();
    expect(hall.requirements?.length).toBeGreaterThan(3);
    expect(hall.requirements?.some((text) => text.includes('enclosed'))).toBe(true);
    const bulldoze = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'bulldoze')!,
    );
    expect(bulldoze.requirements).toBeNull();
    expect(bulldoze.costText).toBeNull();
  });

  it('describes demolition accurately as structure-only removal', () => {
    const demolish = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'demolish')!,
    );
    expect(demolish.description).toContain('preserving foundation, floor, items and zoning');
    const paving = detailModelForEntry(
      allMenuEntries().find((menuEntry) => menuEntry.tool === 'floor')!,
    );
    expect(paving.description).toContain('does not create a building');
  });
});
