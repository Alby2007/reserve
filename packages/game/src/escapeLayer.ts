/**
 * Layered Escape resolution: one press resolves exactly one layer. An open flyout
 * closes first; otherwise an active tool deselects into neutral inspect mode;
 * otherwise nothing happens.
 */
export function escapeLayerAction(
  flyoutOpen: boolean,
  toolActive: boolean,
): 'close-flyout' | 'deselect-tool' | 'none' {
  if (flyoutOpen) {
    return 'close-flyout';
  }
  if (toolActive) {
    return 'deselect-tool';
  }
  return 'none';
}
