import { describe, expect, it } from 'vitest';

import {
  assertTransition,
  canTransition,
} from '../../src/modules/payments/payment-state-machine';

describe('payment state machine', () => {
  it.each([
    ['PENDING', 'APPROVED'],
    ['PENDING', 'DECLINED'],
    ['PENDING', 'FAILED'],
    ['PENDING', 'CANCELED'],
    ['APPROVED', 'REFUNDED'],
  ] as const)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ['APPROVED', 'PENDING'],
    ['DECLINED', 'APPROVED'],
    ['FAILED', 'PENDING'],
    ['CANCELED', 'APPROVED'],
    ['REFUNDED', 'APPROVED'],
    ['PENDING', 'REFUNDED'],
  ] as const)('blocks %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('throws a 409 PAYMENT_INVALID_TRANSITION for an invalid transition', () => {
    expect(() => assertTransition('APPROVED', 'PENDING')).toThrow(
      expect.objectContaining({
        name: 'AppError',
        statusCode: 409,
        code: 'PAYMENT_INVALID_TRANSITION',
      }),
    );
  });

  it('does not throw for a valid transition', () => {
    expect(() => assertTransition('PENDING', 'APPROVED')).not.toThrow();
  });
});
