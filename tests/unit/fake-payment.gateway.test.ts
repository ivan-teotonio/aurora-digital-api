import { describe, expect, it } from 'vitest';

import { FakePaymentGateway } from '../../src/integrations/fake-payment.gateway';
import { createPaymentGateway } from '../../src/integrations/payment-gateway.factory';
import { JuntosEfazGateway } from '../../src/integrations/juntos-efaz.gateway';
import type { CreatePaymentInput } from '../../src/integrations/payment-gateway';

const paymentInput: CreatePaymentInput = {
  amountInCents: 4990,
  currency: 'BRL',
  reference: 'payment-1',
  method: 'pix',
  description: 'Pedido order-1',
};

const gatewayEnv = {
  PAYMENT_PROVIDER: 'fake',
  JUNTOS_EFAZ_BASE_URL: 'https://gateway.test/api/v1',
  JUNTOS_EFAZ_TOKEN: 'test-token-not-real',
  JUNTOS_EFAZ_TIMEOUT_MS: 1000,
} as const;

describe('FakePaymentGateway', () => {
  it('creates deterministic sequential ids with a pending status', async () => {
    const gateway = new FakePaymentGateway();

    const first = await gateway.createPayment(paymentInput);
    const second = await gateway.createPayment(paymentInput);

    expect(first).toMatchObject({ id: 'fake_1', status: 'pending' });
    expect(first.pixCode).toContain('fake_1');
    expect(second).toMatchObject({ id: 'fake_2', status: 'pending' });
    expect(second.pixCode).toContain('fake_2');
  });

  it('approves a payment and reflects it on getPayment', async () => {
    const gateway = new FakePaymentGateway();
    const created = await gateway.createPayment(paymentInput);

    const approved = await gateway.approvePayment(created.id);
    const fetched = await gateway.getPayment(created.id);

    expect(approved.status).toBe('approved');
    expect(fetched.status).toBe('approved');
  });

  it('declines and cancels payments', async () => {
    const gateway = new FakePaymentGateway();
    const first = await gateway.createPayment(paymentInput);
    const second = await gateway.createPayment(paymentInput);

    expect((await gateway.declinePayment(first.id)).status).toBe('declined');
    expect((await gateway.cancelPayment(second.id)).status).toBe('cancelled');
  });

  it('allows tests to force a status with setStatus', async () => {
    const gateway = new FakePaymentGateway();
    const created = await gateway.createPayment(paymentInput);

    gateway.setStatus(created.id, 'refunded');

    expect((await gateway.getPayment(created.id)).status).toBe('refunded');
  });

  it('throws a provider error for an unknown payment', async () => {
    const gateway = new FakePaymentGateway();

    await expect(gateway.getPayment('missing')).rejects.toMatchObject({
      name: 'PaymentProviderError',
      code: 'PAYMENT_PROVIDER_PAYMENT_NOT_FOUND',
      httpStatus: 404,
    });
  });
});

describe('createPaymentGateway', () => {
  it('creates the fake gateway when PAYMENT_PROVIDER=fake', () => {
    const gateway = createPaymentGateway(gatewayEnv);

    expect(gateway).toBeInstanceOf(FakePaymentGateway);
  });

  it('creates the Juntos Se Faz gateway by default config', () => {
    const gateway = createPaymentGateway({
      ...gatewayEnv,
      PAYMENT_PROVIDER: 'juntos-efaz',
    });

    expect(gateway).toBeInstanceOf(JuntosEfazGateway);
  });

  it('keeps the API bootable without a token and fails on the first call', async () => {
    const gateway = createPaymentGateway({
      ...gatewayEnv,
      PAYMENT_PROVIDER: 'juntos-efaz',
      JUNTOS_EFAZ_TOKEN: '',
    });

    await expect(gateway.createPayment(paymentInput)).rejects.toMatchObject({
      name: 'PaymentProviderError',
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
      httpStatus: 503,
    });
  });
});
