/** Combines person hover information with the build cost, refund or rejection preview. */
export function combinePersonAndCommandPreview(
  personText: string | undefined,
  commandText: string,
): string {
  return personText === undefined ? commandText : `${personText}\n${commandText}`;
}
