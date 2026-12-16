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
  detailsPopulationText: string;
  lockedTownLine: string | null;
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

/** Visiting population is exact for the town the player banks in — it comes
 * from the live world. Every other figure is the static county estimate. */
export function townPopulationText(
  town: RegionTown,
  mode: RegionMapMode,
  visitFacts: VisitingAshcombeFacts | null,
): string {
  const population = displayedTownPopulation(town, mode, visitFacts).toLocaleString('en-GB');
  if (mode === 'visit' && town.id === 'ashcombe' && visitFacts !== null) {
    return population;
  }
  return `About ${population}`;
}

/** Null for a town that can be started. The visit wording is about opening a
 * branch, not starting a game: the player already has one. */
export function lockedTownLine(town: RegionTown, mode: RegionMapMode): string | null {
  if (canStartInTown(town)) return null;
  if (mode === 'visit') {
    return `You can't open a branch in ${town.name} yet. It needs a ${town.licenceNeeded}.`;
  }
  return `${town.name} cannot be started yet. It needs a ${town.licenceNeeded}.`;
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
    detailsPopulationText: townPopulationText(selectedTown, mode, visitFacts),
    lockedTownLine: lockedTownLine(selectedTown, mode),
    ashcombeCustomerLine:
      mode === 'visit' && selectedTown.id === 'ashcombe' && visitFacts !== null
        ? ashcombeCustomerLine(visitFacts)
        : null,
  };
}
