export function measuredPanelTop(headerBottom: number): string {
  return `${headerBottom + 8}px`;
}

/** Bottom inset keeping absolutely positioned HUD panels above the toolbar. */
export function measuredPanelBottom(toolbarHeight: number): string {
  return `${toolbarHeight + 8}px`;
}

export const HUD_PANEL_WIDTH_PX = 240;
export const HUD_PANEL_SIDE_MARGIN_PX = 8;

/**
 * Only one HUD panel is open at a time: opening another replaces the current
 * one, and opening the same one again closes it.
 */
export function panelAfterToggle<T>(current: T | null, panel: T): T | null {
  return current === panel ? null : panel;
}
