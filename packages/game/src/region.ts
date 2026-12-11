import { DEFAULT_STARTING_CASH_PENCE, type PlotDefinition } from '@reserve/sim';

export type RegionTownId =
  'ashcombe' | 'saltby-on-sea' | 'stourton-mills' | 'hartwell-park' | 'kingsford';

export type RegionLicence = 'Town licence' | 'Regional licence';

export interface RegionTown {
  id: RegionTownId;
  name: string;
  population: number;
  line: string;
  licenceNeeded: RegionLicence | null;
  x: number;
  y: number;
  shape: 'circle' | 'square' | 'diamond' | 'triangle' | 'hexagon';
}

export const REGION_TOWNS: readonly RegionTown[] = [
  {
    id: 'ashcombe',
    name: 'Ashcombe',
    population: 2_000,
    line: 'Market town with a bit of everything',
    licenceNeeded: null,
    x: 365,
    y: 285,
    shape: 'circle',
  },
  {
    id: 'saltby-on-sea',
    name: 'Saltby-on-Sea',
    population: 5_000,
    line: 'Retired town with many savers and little borrowing',
    licenceNeeded: 'Town licence',
    x: 160,
    y: 145,
    shape: 'square',
  },
  {
    id: 'stourton-mills',
    name: 'Stourton Mills',
    population: 6_000,
    line: 'Working town that wants loans, riskier',
    licenceNeeded: 'Town licence',
    x: 520,
    y: 145,
    shape: 'triangle',
  },
  {
    id: 'hartwell-park',
    name: 'Hartwell Park',
    population: 3_000,
    line: 'Wealthy and fussy, mortgages',
    licenceNeeded: 'Town licence',
    x: 270,
    y: 445,
    shape: 'diamond',
  },
  {
    id: 'kingsford',
    name: 'Kingsford',
    population: 40_000,
    line: 'City with big money and big rivals',
    licenceNeeded: 'Regional licence',
    x: 555,
    y: 425,
    shape: 'hexagon',
  },
];

export function canStartInTown(town: RegionTown): boolean {
  return town.id === 'ashcombe' && town.licenceNeeded === null;
}

export function licenceText(town: RegionTown): string {
  return town.licenceNeeded ?? 'Open now';
}

export function moneyLeftAfterPlot(plot: PlotDefinition): number {
  return DEFAULT_STARTING_CASH_PENCE - plot.pricePence;
}

/** The new-game regulator choice; Regulated is the default. */
export const REGULATOR_CHOICES = [
  {
    enabled: true,
    label: 'Regulated',
    description:
      "The regulator watches your bank's own money and can close it if you let it run too low.",
  },
  {
    enabled: false,
    label: 'Free run',
    description:
      "No regulator. Your bank can't be closed, so you can learn and build at your own pace.",
  },
] as const;

export const DEFAULT_REGULATOR_ENABLED = true;
