import { describe, expect, it } from 'vitest';

import { calculateTotal, centsToAmount } from '../../src/shared/money';

describe('money', () => {
  it('converts cents to a decimal amount', () => {
    expect(centsToAmount(4990)).toBe(49.9);
    expect(centsToAmount(9990)).toBe(99.9);
    expect(centsToAmount(0)).toBe(0);
  });

  it('calculates the total of priced items', () => {
    expect(calculateTotal([{ unitPriceInCents: 4990, quantity: 2 }])).toBe(
      9980,
    );
    expect(
      calculateTotal([
        { unitPriceInCents: 4990, quantity: 2 },
        { unitPriceInCents: 9990, quantity: 1 },
      ]),
    ).toBe(19970);
  });

  it('returns zero for an empty cart', () => {
    expect(calculateTotal([])).toBe(0);
  });
});
