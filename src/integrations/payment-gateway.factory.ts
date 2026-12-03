import type { Env } from '../config/env';
import { FakePaymentGateway } from './fake-payment.gateway';
import {
  JuntosEfazGateway,
  type FetchImpl,
} from './juntos-efaz.gateway';
import type { PaymentGateway } from './payment-gateway';

export type PaymentGatewayEnv = Pick<
  Env,
  | 'PAYMENT_PROVIDER'
  | 'JUNTOS_EFAZ_BASE_URL'
  | 'JUNTOS_EFAZ_TOKEN'
  | 'JUNTOS_EFAZ_TIMEOUT_MS'
>;

export interface CreatePaymentGatewayOptions {
  fetchImpl?: FetchImpl;
}

export function createPaymentGateway(
  env: PaymentGatewayEnv,
  options: CreatePaymentGatewayOptions = {},
): PaymentGateway {
  if (env.PAYMENT_PROVIDER === 'fake') {
    return new FakePaymentGateway();
  }

  return new JuntosEfazGateway({
    baseUrl: env.JUNTOS_EFAZ_BASE_URL,
    token: env.JUNTOS_EFAZ_TOKEN,
    timeoutMs: env.JUNTOS_EFAZ_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
  });
}
