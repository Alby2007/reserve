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
  'Agnes',
  'Albert',
  'Alfred',
  'Alice',
  'Amelia',
  'Amy',
  'Annie',
  'Arthur',
  'Beatrice',
  'Benjamin',
  'Bernard',
  'Bertha',
  'Charlotte',
  'Clara',
  'Clifford',
  'Cyril',
  'Daisy',
  'Daniel',
  'Dorothy',
  'Edith',
  'Edward',
  'Eleanor',
  'Elsie',
  'Ernest',
  'Ethel',
  'Florence',
  'Frank',
  'Frederick',
  'George',
  'Gertrude',
  'Gladys',
  'Grace',
  'Harold',
  'Harriet',
  'Henry',
  'Herbert',
  'Hilda',
  'Horace',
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
  'Baldwin',
  'Barker',
  'Barnes',
  'Barton',
  'Bennett',
  'Berry',
  'Booth',
  'Bradley',
  'Brooks',
  'Brown',
  'Burgess',
  'Butler',
  'Carter',
  'Chandler',
  'Chapman',
  'Clarke',
  'Coleman',
  'Collins',
  'Cooper',
  'Cox',
  'Curtis',
  'Davies',
  'Dawson',
  'Dixon',
  'Doyle',
  'Duncan',
  'Dunn',
  'Edwards',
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
  'Newton',
  'Norris',
  'Palmer',
  'Parker',
  'Parsons',
  'Pearson',
  'Perkins',
  'Price',
  'Reed',
  'Riley',
  'Roberts',
  'Robinson',
  'Rogers',
  'Russell',
  'Shaw',
  'Simpson',
  'Smith',
  'Spencer',
  'Stevens',
  'Sutton',
  'Taylor',
  'Turner',
  'Walker',
  'Ward',
  'Webb',
  'White',
  'Wilson',
  'Wood',
  'Wright',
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
