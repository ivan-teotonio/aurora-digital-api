import { centsToAmount } from '../shared/money';
import {
  PaymentProviderError,
  type CreatePaymentInput,
  type PaymentGateway,
  type ProviderPayment,
} from './payment-gateway';

export { mapProviderStatus } from './payment-gateway';

export type FetchImpl = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface JuntosEfazGatewayConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  fetchImpl?: FetchImpl;
}

interface GatewayRequestBody {
  amount: number;
  currency: 'BRL';
  reference: string;
  method: 'pix';
  description: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function invalidResponse(): PaymentProviderError {
  return new PaymentProviderError(
    'PAYMENT_PROVIDER_INVALID_RESPONSE',
    502,
    'Resposta inválida do gateway de pagamento',
  );
}

function httpError(status: number): PaymentProviderError {
  if (status === 401 || status === 403) {
    return new PaymentProviderError(
      'PAYMENT_PROVIDER_AUTH_ERROR',
      502,
      'Falha de autenticação no gateway de pagamento',
    );
  }

  if (status === 422) {
    return new PaymentProviderError(
      'PAYMENT_PROVIDER_REJECTED',
      422,
      'Pagamento rejeitado pelo gateway',
    );
  }

  if (status === 429) {
    return new PaymentProviderError(
      'PAYMENT_PROVIDER_RATE_LIMITED',
      503,
      'Limite de requisições do gateway de pagamento excedido',
    );
  }

  return new PaymentProviderError(
    'PAYMENT_PROVIDER_ERROR',
    502,
    'Erro no gateway de pagamento',
  );
}

function mapProviderResponse(payload: unknown): ProviderPayment {
  if (!isRecord(payload)) {
    throw invalidResponse();
  }

  const { id, status, pix_code: pixCodeSnake, pixCode } = payload;

  if (
    typeof id !== 'string' ||
    id.trim() === '' ||
    typeof status !== 'string' ||
    status.trim() === ''
  ) {
    throw invalidResponse();
  }

  const resolvedPixCode =
    typeof pixCodeSnake === 'string'
      ? pixCodeSnake
      : typeof pixCode === 'string'
        ? pixCode
        : undefined;

  return {
    id,
    status,
    ...(resolvedPixCode !== undefined ? { pixCode: resolvedPixCode } : {}),
    raw: payload,
  };
}

export class JuntosEfazGateway implements PaymentGateway {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchImpl;

  constructor(config: JuntosEfazGatewayConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.token = config.token.trim();
    this.timeoutMs = config.timeoutMs;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  createPayment(input: CreatePaymentInput): Promise<ProviderPayment> {
    const body: GatewayRequestBody = {
      amount: centsToAmount(input.amountInCents),
      currency: input.currency,
      reference: input.reference,
      method: input.method,
      description: input.description,
    };

    return this.request('/payments', 'POST', body);
  }

  getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.request(
      `/payments/${encodeURIComponent(providerPaymentId)}`,
      'GET',
    );
  }

  approvePayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.request(
      `/payments/${encodeURIComponent(providerPaymentId)}/approve`,
      'POST',
    );
  }

  declinePayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.request(
      `/payments/${encodeURIComponent(providerPaymentId)}/decline`,
      'POST',
    );
  }

  cancelPayment(providerPaymentId: string): Promise<ProviderPayment> {
    return this.request(
      `/payments/${encodeURIComponent(providerPaymentId)}/cancel`,
      'POST',
    );
  }

  private ensureConfigured(): void {
    if (!this.token) {
      throw new PaymentProviderError(
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        503,
        'Gateway de pagamento não configurado',
      );
    }
  }

  private async request(
    path: string,
    method: 'GET' | 'POST',
    body?: GatewayRequestBody,
  ): Promise<ProviderPayment> {
    this.ensureConfigured();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw httpError(response.status);
      }

      let payload: unknown;

      try {
        payload = await response.json();
      } catch {
        throw invalidResponse();
      }

      return mapProviderResponse(payload);
    } catch (error) {
      if (error instanceof PaymentProviderError) {
        throw error;
      }

      if (isAbortError(error)) {
        throw new PaymentProviderError(
          'PAYMENT_PROVIDER_UNAVAILABLE',
          502,
          'Tempo de resposta do gateway de pagamento esgotado',
        );
      }

      throw new PaymentProviderError(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        502,
        'Falha de comunicação com o gateway de pagamento',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
