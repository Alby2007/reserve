export type GameScreen = 'map' | 'saves' | 'game';

export interface GameShellState<Controller> {
  screen: GameScreen;
  controller: Controller | null;
  countyMapOpen: boolean;
}

export function initialGameShellState<Controller>(): GameShellState<Controller> {
  return { screen: 'map', controller: null, countyMapOpen: false };
}

/** Opens the county map over a live game without touching the controller.
 * The object identity matters: the branch, camera and HUD state all hang off
 * the same mounted game tree when the map closes again. */
export function openCountyMap<Controller>(
  state: GameShellState<Controller>,
): GameShellState<Controller> {
  if (state.screen !== 'game' || state.controller === null || state.countyMapOpen) {
    return state;
  }
  return { ...state, countyMapOpen: true };
}

/** Closes only the overlay. Leaving a game through Main menu is deliberately
 * a different transition. */
export function returnFromCountyMap<Controller>(
  state: GameShellState<Controller>,
): GameShellState<Controller> {
  if (!state.countyMapOpen) return state;
  return { ...state, countyMapOpen: false };
}

/** The requestAnimationFrame loop runs only in the branch and not under the
 * county map. Stopping the loop — not speeding time up later — is what makes
 * a long map visit cost zero simulation time. */
export function gameClockShouldRun<Controller>(state: GameShellState<Controller>): boolean {
  return state.screen === 'game' && state.controller !== null && !state.countyMapOpen;
}

/** Branch keyboard input has the same visibility boundary as the clock: the
 * mounted game remains under the map only to preserve state, not to receive
 * keys. */
export function gameInputEnabled<Controller>(state: GameShellState<Controller>): boolean {
  return state.screen === 'game' && state.controller !== null && !state.countyMapOpen;
}
