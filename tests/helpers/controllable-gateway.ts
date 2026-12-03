import {
  FakePaymentGateway,
} from '../../src/integrations/fake-payment.gateway';
import {
  PaymentProviderError,
  type CreatePaymentInput,
  type ProviderPayment,
} from '../../src/integrations/payment-gateway';

export function providerUnavailable(): PaymentProviderError {
  return new PaymentProviderError(
    'PAYMENT_PROVIDER_UNAVAILABLE',
    502,
    'Tempo de resposta do gateway de pagamento esgotado',
  );
}

/**
 * Fake gateway with failure switches and call counters for integration tests.
 * Each failure switch is consumed by the next matching call.
 */
export class ControllableGateway extends FakePaymentGateway {
  getCalls = 0;
  cancelCalls = 0;
  createCalls = 0;
  approveCalls = 0;
  declineCalls = 0;

  failNextCreate = false;
  failNextGet = false;
  failNextApprove = false;
  failNextDecline = false;
  failNextCancel = false;

  override async createPayment(input: CreatePaymentInput): Promise<ProviderPayment> {
    this.createCalls += 1;

    if (this.failNextCreate) {
      this.failNextCreate = false;
      throw providerUnavailable();
    }

    return super.createPayment(input);
  }

  override async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    this.getCalls += 1;

    if (this.failNextGet) {
      this.failNextGet = false;
      throw providerUnavailable();
    }

    return super.getPayment(providerPaymentId);
  }

  override async approvePayment(
    providerPaymentId: string,
  ): Promise<ProviderPayment> {
    this.approveCalls += 1;

    if (this.failNextApprove) {
      this.failNextApprove = false;
      throw providerUnavailable();
    }

    return super.approvePayment(providerPaymentId);
  }

  override async declinePayment(
    providerPaymentId: string,
  ): Promise<ProviderPayment> {
    this.declineCalls += 1;

    if (this.failNextDecline) {
      this.failNextDecline = false;
      throw providerUnavailable();
    }

    return super.declinePayment(providerPaymentId);
  }

  override async cancelPayment(
    providerPaymentId: string,
  ): Promise<ProviderPayment> {
    this.cancelCalls += 1;

    if (this.failNextCancel) {
      this.failNextCancel = false;
      throw providerUnavailable();
    }

    return super.cancelPayment(providerPaymentId);
  }
}
