/** True when the topmost element at a release point is the canvas itself, not an interactive overlay. */
export function pointerReleaseTargetsCanvas(
  clientX: number,
  clientY: number,
  canvas: Element,
  elementFromPoint: (x: number, y: number) => Element | null,
): boolean {
  return elementFromPoint(clientX, clientY) === canvas;
}
