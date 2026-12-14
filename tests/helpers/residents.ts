import type { PendingTownVisit, Personality, Resident, World } from '@reserve/sim';

/** Distinct Castlegate residents from the world's own register, for tests that
 *  inject town visits. Every account belongs to a real register resident, so
 *  fixtures must draw their people from the register rather than invent them. */
export function castlegateResidents(world: World, count: number): Resident[] {
  const picked: Resident[] = [];
  for (const resident of world.town.residents) {
    if (picked.length >= count) break;
    if (resident.bank !== 'castlegate') continue;
    if (
      world.savingsAccounts.some(
        (account) => account.residentId === resident.id && account.product === 'savings',
      )
    ) {
      continue;
    }
    picked.push(resident);
  }
  if (picked.length < count) {
    throw new Error(`register has only ${picked.length} eligible Castlegate residents`);
  }
  return picked;
}

/** A joiner visit for a real resident — the same shape midnight scheduling
 *  creates, so validation accepts it in a serialised world. */
export function joinerVisitFor(
  resident: Resident,
  minute: number,
  product: 'savings' | 'current' = 'savings',
): PendingTownVisit {
  return {
    kind: 'joiner',
    product,
    accountId: null,
    residentId: resident.id,
    person: resident.person,
    minute,
  };
}

/** Allocate one real Castlegate resident as the owner of a fixture account:
 *  flips their bank to you, exactly as a genuine opening would, and returns
 *  the resident so the fixture can copy their person. Validation requires the
 *  account's person copy to match the resident's own, so fixtures that need a
 *  particular personality must ask for it rather than invent one. */
export function allocateResidentOwner(
  world: World,
  personality?: Personality,
  product: 'savings' | 'current' = 'savings',
): Resident {
  const owner = world.town.residents.find(
    (resident) =>
      resident.bank === 'castlegate' &&
      (personality === undefined || resident.person.personality === personality) &&
      !world.savingsAccounts.some(
        (account) => account.residentId === resident.id && account.product === product,
      ),
  );
  if (owner === undefined) {
    throw new Error(
      `no unbanked ${personality ?? 'any-personality'} resident left in the register`,
    );
  }
  owner.bank = 'you';
  return owner;
}
