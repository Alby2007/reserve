export const PLOT_IDS = ['high-street', 'edge-of-town'] as const;
export type PlotId = (typeof PLOT_IDS)[number];

export interface PlotDefinition {
  id: PlotId;
  name: string;
  width: number;
  height: number;
  pricePence: number;
  joinerFactor: number;
}

export const PLOT_DEFINITIONS = [
  {
    id: 'high-street',
    name: 'High Street',
    width: 24,
    height: 18,
    pricePence: 3_000_000,
    joinerFactor: 1.3,
  },
  {
    id: 'edge-of-town',
    name: 'Edge of town',
    width: 40,
    height: 30,
    pricePence: 500_000,
    joinerFactor: 1,
  },
] as const satisfies readonly PlotDefinition[];

export function isPlotId(value: unknown): value is PlotId {
  return PLOT_IDS.some((plotId) => plotId === value);
}

export function getPlotDefinition(plotId: PlotId): PlotDefinition {
  const definition = PLOT_DEFINITIONS.find((plot) => plot.id === plotId);
  if (definition === undefined) {
    throw new Error(`Unknown plot id: ${plotId}`);
  }

  return definition;
}
