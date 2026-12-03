import type { PaymentStatus } from '@prisma/client';

import { AppError } from '../../shared/errors/app-error';

const ALLOWED_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  PENDING: ['APPROVED', 'DECLINED', 'FAILED', 'CANCELED'],
  APPROVED: ['REFUNDED'],
  DECLINED: [],
  FAILED: [],
  CANCELED: [],
  REFUNDED: [],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransition(from, to)) {
    throw new AppError(
      409,
      'PAYMENT_INVALID_TRANSITION',
      `Transição de pagamento inválida: ${from} para ${to}`,
      { from, to },
    );
  }
}
