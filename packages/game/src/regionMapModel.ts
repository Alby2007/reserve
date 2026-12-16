import { canStartInTown, type RegionTown } from './region';

export type RegionMapMode = 'new-game' | 'visit';

export interface VisitingAshcombeFacts {
  population: number;
  bankingWithYou: number;
  castlegateCustomers: number;
}

export interface RegionMapViewModel {
  subtitle: string;
  showPlotChoices: boolean;
  showRegulatorChoices: boolean;
  showStartButton: boolean;
  showChooseSave: boolean;
  showReturnToBranch: boolean;
  showLockedControl: boolean;
  detailsPopulation: number;
  ashcombeCustomerLine: string | null;
}

export function displayedTownPopulation(
  town: RegionTown,
  mode: RegionMapMode,
  visitFacts: VisitingAshcombeFacts | null,
): number {
  if (mode === 'visit' && town.id === 'ashcombe' && visitFacts !== null) {
    return visitFacts.population;
  }
  return town.population;
}

export function isPlayerBranch(town: RegionTown, mode: RegionMapMode): boolean {
  return mode === 'visit' && town.id === 'ashcombe';
}

export function ashcombeCustomerLine(facts: VisitingAshcombeFacts): string {
  return `${facts.bankingWithYou.toLocaleString('en-GB')} bank with you, ${facts.castlegateCustomers.toLocaleString('en-GB')} with Castlegate.`;
}

/** All new-game/visit differences in one pure model so the React component is
 * only rendering. In particular, the visit has no path that can buy a plot,
 * start a game, change the regulator or open the save screen. */
export function regionMapViewModel(
  selectedTown: RegionTown,
  mode: RegionMapMode,
  visitFacts: VisitingAshcombeFacts | null,
): RegionMapViewModel {
  const startableNewGame = mode === 'new-game' && canStartInTown(selectedTown);
  return {
    subtitle: mode === 'visit' ? 'Your county.' : 'Choose where to open your first branch.',
    showPlotChoices: startableNewGame,
    showRegulatorChoices: startableNewGame,
    showStartButton: startableNewGame,
    showChooseSave: mode === 'new-game',
    showReturnToBranch: mode === 'visit',
    showLockedControl: mode === 'new-game' && !canStartInTown(selectedTown),
    detailsPopulation: displayedTownPopulation(selectedTown, mode, visitFacts),
    ashcombeCustomerLine:
      mode === 'visit' && selectedTown.id === 'ashcombe' && visitFacts !== null
        ? ashcombeCustomerLine(visitFacts)
        : null,
  };
}
