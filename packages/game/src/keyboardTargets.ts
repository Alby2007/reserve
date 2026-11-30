/**
 * True when a keyboard event targets an editable control, so game shortcuts
 * (pause, speed, camera, rotation) must not fire while the user is typing.
 * Implemented with duck typing so it stays testable without a DOM.
 */
export function isEditableKeyTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') {
    return false;
  }

  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  if (element.isContentEditable === true) {
    return true;
  }

  if (typeof element.tagName !== 'string') {
    return false;
  }

  const tag = element.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}
