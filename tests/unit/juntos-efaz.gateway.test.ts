import { describe, expect, it, vi } from 'vitest';

import {
  JuntosEfazGateway,
  mapProviderStatus,
  type FetchImpl,
} from '../../src/integrations/juntos-efaz.gateway';
import type { CreatePaymentInput } from '../../src/integrations/payment-gateway';

const BASE_URL = 'https://gateway.test/api/v1';
const TOKEN = 'test-token-not-real';

const paymentInput: CreatePaymentInput = {
  amountInCents: 4990,
  currency: 'BRL',
  reference: 'payment-1',
  method: 'pix',
  description: 'Pedido order-1',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createGateway(fetchImpl: FetchImpl, token = TOKEN) {
  return new JuntosEfazGateway({
    baseUrl: BASE_URL,
    token,
    timeoutMs: 1000,
    fetchImpl,
  });
}

async function expectProviderError(
  promise: Promise<unknown>,
  code: string,
  httpStatus: number,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: 'PaymentProviderError',
    code,
    httpStatus,
  });
}

describe('JuntosEfazGateway', () => {
  describe('createPayment', () => {
    it('posts the payment payload with bearer auth and maps pix_code', async () => {
      const providerBody = {
        id: 'provider-payment-1',
        status: 'pending',
        pix_code: 'PIX-CODE-123',
      };
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockResolvedValueOnce(jsonResponse(providerBody));

      const gateway = createGateway(fetchImpl);
      const result = await gateway.createPayment(paymentInput);

      expect(fetchImpl).toHaveBeenCalledTimes(1);

      const [url, init] = fetchImpl.mock.calls[0];

      expect(url).toBe(`${BASE_URL}/payments`);
      expect(init?.method).toBe('POST');
      expect(init?.headers).toMatchObject({
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      });
      expect(JSON.parse(String(init?.body))).toEqual({
        amount: 49.9,
        currency: 'BRL',
        reference: 'payment-1',
        method: 'pix',
        description: 'Pedido order-1',
      });

      expect(result).toMatchObject({
        id: 'provider-payment-1',
        status: 'pending',
        pixCode: 'PIX-CODE-123',
      });
      expect(result.raw).toEqual(providerBody);
    });

    it('accepts a pixCode field as well as pix_code', async () => {
      const fetchImpl = vi.fn<FetchImpl>().mockResolvedValueOnce(
        jsonResponse({
          id: 'provider-payment-2',
          status: 'pending',
          pixCode: 'PIX-CODE-456',
        }),
      );

      const result = await createGateway(fetchImpl).createPayment(paymentInput);

      expect(result.pixCode).toBe('PIX-CODE-456');
    });

    it('maps abort and network failures to PAYMENT_PROVIDER_UNAVAILABLE', async () => {
      const abortingFetch = vi.fn<FetchImpl>((_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('The operation was aborted');
            error.name = 'AbortError';
            reject(error);
          });
        });
      });

      const gateway = new JuntosEfazGateway({
        baseUrl: BASE_URL,
        token: TOKEN,
        timeoutMs: 5,
        fetchImpl: abortingFetch,
      });

      await expectProviderError(
        gateway.createPayment(paymentInput),
        'PAYMENT_PROVIDER_UNAVAILABLE',
        502,
      );
    });

    it('maps a network rejection to PAYMENT_PROVIDER_UNAVAILABLE', async () => {
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockRejectedValueOnce(new TypeError('fetch failed'));

      await expectProviderError(
        createGateway(fetchImpl).createPayment(paymentInput),
        'PAYMENT_PROVIDER_UNAVAILABLE',
        502,
      );
    });
  });

  describe('provider HTTP errors', () => {
    it.each([
      [401, 'PAYMENT_PROVIDER_AUTH_ERROR', 502],
      [422, 'PAYMENT_PROVIDER_REJECTED', 422],
      [429, 'PAYMENT_PROVIDER_RATE_LIMITED', 503],
      [500, 'PAYMENT_PROVIDER_ERROR', 502],
    ])('maps HTTP %i to %s with local status %i', async (status, code, httpStatus) => {
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockResolvedValueOnce(jsonResponse({ error: 'provider error' }, status));

      await expectProviderError(
        createGateway(fetchImpl).createPayment(paymentInput),
        code,
        httpStatus,
      );
    });
  });

  describe('invalid provider responses', () => {
    it.each([
      ['missing id', { status: 'pending' }],
      ['missing status', { id: 'provider-payment-1' }],
      ['empty id', { id: '', status: 'pending' }],
      ['non-object payload', ['unexpected']],
    ])('rejects a response with %s', async (_label, body) => {
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockResolvedValueOnce(jsonResponse(body));

      await expectProviderError(
        createGateway(fetchImpl).createPayment(paymentInput),
        'PAYMENT_PROVIDER_INVALID_RESPONSE',
        502,
      );
    });

    it('rejects a non-JSON response body', async () => {
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockResolvedValueOnce(new Response('not-json', { status: 200 }));

      await expectProviderError(
        createGateway(fetchImpl).createPayment(paymentInput),
        'PAYMENT_PROVIDER_INVALID_RESPONSE',
        502,
      );
    });
  });

  describe('payment actions', () => {
    it.each([
      ['approvePayment', 'approve', 'approved'],
      ['declinePayment', 'decline', 'declined'],
      ['cancelPayment', 'cancel', 'cancelled'],
    ] as const)(
      '%s posts to the %s action and returns the provider status',
      async (method, action, providerStatus) => {
        const fetchImpl = vi
          .fn<FetchImpl>()
          .mockResolvedValueOnce(
            jsonResponse({ id: 'provider-payment-1', status: providerStatus }),
          );

        const gateway = createGateway(fetchImpl);
        const result = await gateway[method]('provider-payment-1');

        const [url, init] = fetchImpl.mock.calls[0];

        expect(url).toBe(`${BASE_URL}/payments/provider-payment-1/${action}`);
        expect(init?.method).toBe('POST');
        expect(result.status).toBe(providerStatus);
      },
    );

    it('gets a payment by provider id', async () => {
      const fetchImpl = vi
        .fn<FetchImpl>()
        .mockResolvedValueOnce(
          jsonResponse({ id: 'provider-payment-1', status: 'pending' }),
        );

      const result = await createGateway(fetchImpl).getPayment(
        'provider-payment-1',
      );

      const [url, init] = fetchImpl.mock.calls[0];

      expect(url).toBe(`${BASE_URL}/payments/provider-payment-1`);
      expect(init?.method).toBe('GET');
      expect(result.id).toBe('provider-payment-1');
    });
  });

  describe('configuration', () => {
    it('fails lazily when the token is missing', async () => {
      const fetchImpl = vi.fn<FetchImpl>();

      await expectProviderError(
        createGateway(fetchImpl, '').createPayment(paymentInput),
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        503,
      );
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('mapProviderStatus', () => {
    it.each([
      ['pending', 'PENDING'],
      ['approved', 'APPROVED'],
      ['declined', 'DECLINED'],
      ['failed', 'FAILED'],
      ['cancelled', 'CANCELED'],
      ['canceled', 'CANCELED'],
      ['refunded', 'REFUNDED'],
      ['APPROVED', 'APPROVED'],
    ])('maps %s to %s', (providerStatus, localStatus) => {
      expect(mapProviderStatus(providerStatus)).toBe(localStatus);
    });

    it('returns undefined for an unknown status', () => {
      expect(mapProviderStatus('in_review')).toBeUndefined();
    });
  });
});
