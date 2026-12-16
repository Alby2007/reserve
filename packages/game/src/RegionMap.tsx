import {
  DEFAULT_STARTING_CASH_PENCE,
  formatMoney,
  PLOT_DEFINITIONS,
  toMoney,
  type PlotId,
} from '@reserve/sim';
import { useState } from 'react';

import { plotJoinerEffectText } from './plotText';
import {
  canStartInTown,
  DEFAULT_REGULATOR_ENABLED,
  licenceText,
  moneyLeftAfterPlot,
  REGION_TOWNS,
  REGULATOR_CHOICES,
  type RegionTown,
  type RegionTownId,
} from './region';
import {
  displayedTownPopulation,
  isPlayerBranch,
  regionMapViewModel,
  type VisitingAshcombeFacts,
} from './regionMapModel';

interface NewGameRegionMapProps {
  mode?: 'new-game';
  onStart: (plotId: PlotId, regulatorEnabled: boolean) => void;
  onChooseSave: () => void;
}

interface VisitRegionMapProps {
  mode: 'visit';
  visitFacts: VisitingAshcombeFacts;
  onReturn: () => void;
}

type RegionMapProps = NewGameRegionMapProps | VisitRegionMapProps;

function populationText(population: number): string {
  return `About ${population.toLocaleString('en-GB')}`;
}

function TownMarkerShape({ town }: { town: RegionTown }) {
  if (town.shape === 'circle') return <circle r="13" />;
  if (town.shape === 'square') return <rect height="23" width="23" x="-11.5" y="-11.5" />;
  if (town.shape === 'diamond') return <polygon points="0,-14 14,0 0,14 -14,0" />;
  if (town.shape === 'triangle') return <polygon points="0,-14 13,11 -13,11" />;
  return <polygon points="-7,-12 7,-12 14,0 7,12 -7,12 -14,0" />;
}

export function RegionMap(props: RegionMapProps) {
  const [selectedTownId, setSelectedTownId] = useState<RegionTownId>('ashcombe');
  const [selectedPlotId, setSelectedPlotId] = useState<PlotId | null>(null);
  const [regulatorEnabled, setRegulatorEnabled] = useState<boolean>(DEFAULT_REGULATOR_ENABLED);
  const selectedTown = REGION_TOWNS.find((town) => town.id === selectedTownId) ?? REGION_TOWNS[0]!;
  const selectedPlot = PLOT_DEFINITIONS.find((plot) => plot.id === selectedPlotId) ?? null;
  const startable = canStartInTown(selectedTown);
  const mode = props.mode ?? 'new-game';
  const visitFacts = props.mode === 'visit' ? props.visitFacts : null;
  const view = regionMapViewModel(selectedTown, mode, visitFacts);

  const chooseTown = (town: RegionTown): void => {
    setSelectedTownId(town.id);
    if (!canStartInTown(town)) setSelectedPlotId(null);
  };

  const start = (): void => {
    if (!view.showStartButton || selectedPlotId === null || props.mode === 'visit') return;
    props.onStart(selectedPlotId, regulatorEnabled);
  };

  const chooseSave = (): void => {
    if (props.mode === 'visit') return;
    props.onChooseSave();
  };

  const returnToBranch = (): void => {
    if (props.mode !== 'visit') return;
    props.onReturn();
  };

  return (
    <section className="map-screen" aria-label="County map">
      <div className="map-canvas-panel">
        <div className="map-title-block">
          <h1>Reserve</h1>
          <p>{view.subtitle}</p>
        </div>
        <svg className="county-map" role="img" aria-label="County map" viewBox="0 0 700 560">
          <rect className="sea" x="0" y="0" width="700" height="560" />
          <polygon
            className="county-outline"
            points="104,54 286,26 486,42 632,92 674,226 642,432 536,524 318,538 142,490 68,344 82,168"
          />
          <path className="river" d="M488 42 C462 114 488 172 448 236 C410 298 434 388 388 538" />
          <path className="road" d="M162 145 C250 196 300 236 365 285 C430 334 492 376 555 425" />
          <path className="road" d="M520 145 C474 202 425 244 365 285 C326 330 296 382 270 445" />
          {REGION_TOWNS.map((town) => {
            const selected = town.id === selectedTown.id;
            const locked = !canStartInTown(town);
            const branch = isPlayerBranch(town, mode);
            return (
              <g
                aria-label={`Select ${town.name}`}
                aria-pressed={selected}
                className={`town-marker ${selected ? 'selected' : ''} ${locked ? 'locked' : ''} ${branch ? 'branch' : ''}`}
                key={town.id}
                role="button"
                tabIndex={0}
                transform={`translate(${town.x} ${town.y})`}
                onClick={() => chooseTown(town)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    chooseTown(town);
                  }
                }}
              >
                {branch && <circle className="branch-ring" r="18" />}
                <TownMarkerShape town={town} />
                <text className="town-name" y="31">
                  {town.name}
                </text>
                <text className="town-population" y="45">
                  {populationText(displayedTownPopulation(town, mode, visitFacts))}
                </text>
                {branch && (
                  <text className="town-branch" y="59">
                    Your branch
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <aside className="region-details" aria-label="Town details">
        <p className="region-eyebrow">Selected town</p>
        <h2>{selectedTown.name}</h2>
        <dl className="region-facts">
          <div>
            <dt>Population</dt>
            <dd>{populationText(view.detailsPopulation)}</dd>
          </div>
          <div>
            <dt>Licence</dt>
            <dd>{licenceText(selectedTown)}</dd>
          </div>
        </dl>
        <p className="town-line">{selectedTown.line}</p>

        {!startable && (
          <div className="locked-town-note">
            <p>
              {selectedTown.name} cannot be started yet. It needs a {selectedTown.licenceNeeded}.
            </p>
            {view.showLockedControl && (
              <button disabled type="button">
                Locked
              </button>
            )}
          </div>
        )}

        {mode === 'visit' && view.ashcombeCustomerLine !== null && (
          <div className="ashcombe-brief">
            <p>{view.ashcombeCustomerLine}</p>
          </div>
        )}

        {view.showPlotChoices && (
          <>
            <div className="ashcombe-brief">
              <p>Castlegate Building Society has all 2,000 as customers at 2.00%.</p>
              <p>
                Starting cash <strong>{formatMoney(toMoney(DEFAULT_STARTING_CASH_PENCE))}</strong>
              </p>
            </div>
            <div aria-label="Choose a plot" className="plot-choice-list" role="radiogroup">
              {PLOT_DEFINITIONS.map((plot) => {
                const selected = plot.id === selectedPlotId;
                return (
                  <button
                    aria-checked={selected}
                    className={`plot-choice ${selected ? 'selected' : ''}`}
                    key={plot.id}
                    role="radio"
                    type="button"
                    onClick={() => setSelectedPlotId(plot.id)}
                  >
                    <span className="plot-choice-heading">
                      <strong>{plot.name}</strong>
                      <span>
                        {plot.width} × {plot.height}
                      </span>
                    </span>
                    <span>Price {formatMoney(toMoney(plot.pricePence))}</span>
                    <span>{plotJoinerEffectText(plot.joinerFactor)}</span>
                    <span>
                      Money left after buying{' '}
                      <strong>{formatMoney(toMoney(moneyLeftAfterPlot(plot)))}</strong>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="plot-note">The plot cannot be changed after the start.</p>
          </>
        )}
        {view.showRegulatorChoices && (
          <>
            <div aria-label="Regulator" className="plot-choice-list" role="radiogroup">
              {REGULATOR_CHOICES.map((choice) => {
                const selected = choice.enabled === regulatorEnabled;
                return (
                  <button
                    aria-checked={selected}
                    className={`plot-choice ${selected ? 'selected' : ''}`}
                    key={choice.label}
                    role="radio"
                    type="button"
                    onClick={() => setRegulatorEnabled(choice.enabled)}
                  >
                    <span className="plot-choice-heading">
                      <strong>{choice.label}</strong>
                    </span>
                    <span>{choice.description}</span>
                  </button>
                );
              })}
            </div>
            <p className="plot-note">This cannot be changed after the start.</p>
          </>
        )}
        {view.showStartButton && (
          <button
            className="start-game-button"
            disabled={selectedPlot === null}
            type="button"
            onClick={start}
          >
            {selectedPlot === null ? 'Choose a plot' : `Buy ${selectedPlot.name} and start`}
          </button>
        )}
        {view.showReturnToBranch && (
          <button
            autoFocus
            className="start-game-button return-branch-button"
            type="button"
            onClick={returnToBranch}
          >
            Return to branch
          </button>
        )}
        {view.showChooseSave && (
          <button
            className="start-game-button choose-save-button"
            type="button"
            onClick={chooseSave}
          >
            Choose save
          </button>
        )}
      </aside>
    </section>
  );
}
