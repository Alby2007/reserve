import type { Person, Personality } from '@reserve/sim';

export function testPerson(personality: Personality = 'ordinary', name = 'Test Person'): Person {
  return { name, personality, livelihood: 'trades-and-works' };
}
