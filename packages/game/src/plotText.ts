export function plotJoinerEffectText(joinerFactor: number): string {
  if (joinerFactor === 1) return 'Normal';
  return `${Math.round((joinerFactor - 1) * 100)}% more people join you`;
}
