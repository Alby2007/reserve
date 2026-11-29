declare const moneyBrand: unique symbol;

/** Integer pence. The brand prevents accidental use of arbitrary numbers as money. */
export type Money = number & { readonly [moneyBrand]: true };

export function toMoney(value: number): Money {
  if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
    throw new Error('Money must be a safe integer number of pence');
  }

  return value as Money;
}

export function isMoneyValue(value: unknown): value is Money {
  return typeof value === 'number' && Number.isSafeInteger(value) && !Object.is(value, -0);
}

function groupThousands(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatMoney(value: Money): string {
  const absoluteValue = Math.abs(value);
  const pounds = Math.trunc(absoluteValue / 100);
  const pence = absoluteValue % 100;
  const sign = value < 0 ? '-' : '';

  return `${sign}£${groupThousands(pounds)}.${pence.toString().padStart(2, '0')}`;
}
