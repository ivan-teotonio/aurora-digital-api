import {
  PaymentProviderError,
  type CreatePaymentInput,
  type PaymentGateway,
  type ProviderPayment,
  type ProviderPaymentStatus,
} from './payment-gateway';

export class FakePaymentGateway implements PaymentGateway {
  private sequence = 0;
  private readonly payments = new Map<string, ProviderPayment>();

  async createPayment(input: CreatePaymentInput): Promise<ProviderPayment> {
    const id = `fake_${(this.sequence += 1)}`;
    const pixCode = `SIMULATED_PIX_NOT_PAYABLE_${id}`;

    const payment: ProviderPayment = {
      id,
      status: 'pending',
      pixCode,
      raw: {
        id,
        status: 'pending',
        pix_code: pixCode,
        amount: input.amountInCents / 100,
        reference: input.reference,
      },
    };

    this.payments.set(id, payment);

    return { ...payment };
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    return { ...this.getOrFail(providerPaymentId) };
  }

  async approvePayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.setStatus(providerPaymentId, 'approved');
  }

  async declinePayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.setStatus(providerPaymentId, 'declined');
  }

  async cancelPayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.setStatus(providerPaymentId, 'cancelled');
  }

  setStatus(
    providerPaymentId: string,
    status: ProviderPaymentStatus,
  ): ProviderPayment {
    const current = this.getOrFail(providerPaymentId);
    const updated: ProviderPayment = {
      ...current,
      status,
      raw: { ...(current.raw as object), status },
    };

    this.payments.set(providerPaymentId, updated);

    return { ...updated };
  }

  private getOrFail(providerPaymentId: string): ProviderPayment {
    const payment = this.payments.get(providerPaymentId);

    if (!payment) {
      throw new PaymentProviderError(
        'PAYMENT_PROVIDER_PAYMENT_NOT_FOUND',
        404,
        'Pagamento não encontrado no provedor fake',
      );
    }

    return payment;
  }
}
