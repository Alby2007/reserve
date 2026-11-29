export const ROOM_LABEL_FONT_SIZE_PX = 12;

/** Counter-scales room-label text so its screen height stays independent of camera zoom. */
export function roomLabelScaleForZoom(zoom: number): number {
  return 1 / zoom;
}

export function roomLabelScreenFontSizePx(zoom: number): number {
  return ROOM_LABEL_FONT_SIZE_PX * zoom * roomLabelScaleForZoom(zoom);
}
