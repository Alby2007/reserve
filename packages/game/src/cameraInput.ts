const PAN_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);

/** Pure held-key state for camera panning; no DOM or timer dependencies. */
export class CameraKeyInput {
  private readonly pressedKeys = new Set<string>();

  public keyDown(key: string): boolean {
    const normalised = key.toLowerCase();
    if (!PAN_KEYS.has(normalised)) {
      return false;
    }

    this.pressedKeys.add(normalised);
    return true;
  }

  public keyUp(key: string): void {
    this.pressedKeys.delete(key.toLowerCase());
  }

  public blur(): void {
    this.pressedKeys.clear();
  }

  public direction(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const key of this.pressedKeys) {
      if (key === 'w' || key === 'arrowup') {
        y -= 1;
      } else if (key === 's' || key === 'arrowdown') {
        y += 1;
      } else if (key === 'a' || key === 'arrowleft') {
        x -= 1;
      } else if (key === 'd' || key === 'arrowright') {
        x += 1;
      }
    }

    return { x, y };
  }

  public isPressed(key: string): boolean {
    return this.pressedKeys.has(key.toLowerCase());
  }
}
