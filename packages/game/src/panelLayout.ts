export function measuredPanelTop(headerBottom: number): string {
  return `${headerBottom + 8}px`;
}

export const HUD_PANEL_WIDTH_PX = 240;
export const HUD_PANEL_GAP_PX = 8;
export const HUD_PANEL_SIDE_MARGIN_PX = 8;

/** Number of fixed-width HUD panels that fit side by side in the viewport. */
export function visiblePanelCapacity(viewportWidth: number): number {
  const availableWidth = viewportWidth - HUD_PANEL_SIDE_MARGIN_PX * 2 + HUD_PANEL_GAP_PX;
  return Math.max(1, Math.floor(availableWidth / (HUD_PANEL_WIDTH_PX + HUD_PANEL_GAP_PX)));
}

/** Opens a panel, dropping the oldest open panel when the visible capacity is full. */
export function panelsAfterOpening<T>(openPanels: readonly T[], panel: T, capacity: number): T[] {
  const withoutPanel = openPanels.filter((candidate) => candidate !== panel);
  return [...withoutPanel, panel].slice(-Math.max(1, capacity));
}

/** Keeps the most recently opened panels after the viewport capacity changes. */
export function capOpenPanels<T>(openPanels: readonly T[], capacity: number): T[] {
  return openPanels.slice(-Math.max(1, capacity));
}
