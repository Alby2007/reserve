import { drawLivelihood, type Livelihood } from './livelihoods.js';
import { nextPrng, type PrngState } from './prng.js';

export type Personality = 'ordinary' | 'loyal' | 'bargain' | 'impatient' | 'worrier';

export interface Person {
  name: string;
  personality: Personality;
  /** How they earn their living — drawn once at creation from the town mix,
   * fixed for life. Downturns hit one livelihood hard rather than everyone a
   * little. */
  livelihood: Livelihood;
}

export const PERSONALITIES = ['ordinary', 'loyal', 'bargain', 'impatient', 'worrier'] as const;

export type MoodBand = 'content' | 'unhappy' | 'fed up';

export function moodBand(mood: number): MoodBand {
  return mood >= 50 ? 'content' : mood >= 25 ? 'unhappy' : 'fed up';
}

const FIRST_NAMES = [
  'Alice',
  'Amelia',
  'Arthur',
  'Beatrice',
  'Benjamin',
  'Charlotte',
  'Daniel',
  'Edith',
  'Edward',
  'Eleanor',
  'Florence',
  'Frederick',
  'George',
  'Grace',
  'Harold',
  'Harriet',
  'Henry',
  'Iris',
  'James',
  'Jessica',
  'John',
  'Joseph',
  'Katherine',
  'Leonard',
  'Lily',
  'Margaret',
  'Mary',
  'Michael',
  'Nancy',
  'Oliver',
  'Owen',
  'Peter',
  'Philip',
  'Rose',
  'Ruby',
  'Samuel',
  'Sarah',
  'Stanley',
  'Thomas',
  'Victoria',
  'Walter',
  'William',
] as const;

const SURNAMES = [
  'Atkins',
  'Baker',
  'Bennett',
  'Bradley',
  'Brooks',
  'Brown',
  'Carter',
  'Chapman',
  'Clarke',
  'Cooper',
  'Davies',
  'Dawson',
  'Ellis',
  'Evans',
  'Fletcher',
  'Foster',
  'Gibson',
  'Green',
  'Hall',
  'Harris',
  'Harrison',
  'Holmes',
  'Hughes',
  'Jackson',
  'Johnson',
  'Lewis',
  'Mason',
  'Mitchell',
  'Morgan',
  'Morris',
  'Palmer',
  'Parker',
  'Pearson',
  'Price',
  'Reed',
  'Roberts',
  'Robinson',
  'Shaw',
  'Smith',
  'Taylor',
  'Turner',
  'Walker',
  'Ward',
  'Wilson',
] as const;

export function drawPerson(
  prng: PrngState,
  weights: Readonly<Record<Personality, number>>,
  livelihoodPrng: PrngState,
  livelihoodMix: Readonly<Record<Livelihood, number>>,
): Person {
  const total = PERSONALITIES.reduce((sum, personality) => sum + weights[personality], 0);
  const draw = nextPrng(prng) * total;
  let cursor = 0;
  let personality: Personality = 'ordinary';
  for (const candidate of PERSONALITIES) {
    cursor += weights[candidate];
    if (draw < cursor) {
      personality = candidate;
      break;
    }
  }
  const first = FIRST_NAMES[Math.floor(nextPrng(prng) * FIRST_NAMES.length)] ?? 'Alice';
  const last = SURNAMES[Math.floor(nextPrng(prng) * SURNAMES.length)] ?? 'Smith';
  // The livelihood consumes its own stream exactly once per person, after the
  // legacy draws, so no existing randomness moves.
  const livelihood = drawLivelihood(livelihoodPrng, livelihoodMix);
  return { name: `${first} ${last}`, personality, livelihood };
}
