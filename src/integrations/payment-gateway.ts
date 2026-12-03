import type { PaymentStatus } from '@prisma/client';

export type ProviderPaymentStatus =
  | 'pending'
  | 'approved'
  | 'declined'
  | 'failed'
  | 'cancelled'
  | 'canceled'
  | 'refunded'
  | string;

export interface CreatePaymentInput {
  amountInCents: number;
  currency: 'BRL';
  reference: string;
  method: 'pix';
  description: string;
}

export interface ProviderPayment {
  id: string;
  status: ProviderPaymentStatus;
  pixCode?: string;
  raw: unknown;
}

export interface PaymentGateway {
  createPayment(input: CreatePaymentInput): Promise<ProviderPayment>;
  getPayment(providerPaymentId: string): Promise<ProviderPayment>;
  approvePayment(providerPaymentId: string): Promise<ProviderPayment>;
  declinePayment(providerPaymentId: string): Promise<ProviderPayment>;
  cancelPayment(providerPaymentId: string): Promise<ProviderPayment>;
}

export class PaymentProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = 'PaymentProviderError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const PROVIDER_STATUS_MAP: Record<string, PaymentStatus> = {
  pending: 'PENDING',
  approved: 'APPROVED',
  declined: 'DECLINED',
  failed: 'FAILED',
  cancelled: 'CANCELED',
  canceled: 'CANCELED',
  refunded: 'REFUNDED',
};

export function mapProviderStatus(
  providerStatus: string,
): PaymentStatus | undefined {
  return PROVIDER_STATUS_MAP[providerStatus.trim().toLowerCase()];
}
