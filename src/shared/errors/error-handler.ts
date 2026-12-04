import { randomUUID } from 'node:crypto';

import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

import { PaymentProviderError } from '../../integrations/payment-gateway';
import { logger } from '../logger';
import { AppError } from './app-error';

interface MappedError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

function isJsonSyntaxError(error: unknown): boolean {
  return error instanceof SyntaxError && 'body' in error;
}

function isPayloadTooLarge(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error as { type?: unknown }).type === 'entity.too.large'
  );
}

function mapError(error: unknown): MappedError {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }

  if (error instanceof PaymentProviderError) {
    return {
      statusCode: error.httpStatus,
      code: error.code,
      message: error.message,
    };
  }

  if (error instanceof ZodError) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Dados inválidos',
      details: error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }

  if (isJsonSyntaxError(error)) {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'JSON inválido no corpo da requisição',
    };
  }

  if (isPayloadTooLarge(error)) {
    return {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Corpo da requisição excede o limite permitido',
    };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return {
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Registro já existe',
        details: { target: error.meta?.target },
      };
    }

    if (error.code === 'P2025') {
      return {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Registro não encontrado',
      };
    }
  }

  return {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Erro interno do servidor',
  };
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = res.locals.requestId
    ? String(res.locals.requestId)
    : req.id
      ? String(req.id)
      : randomUUID();

  const mapped = mapError(error);

  if (mapped.statusCode >= 500) {
    logger.error({ err: error, requestId }, 'Unhandled request error');
  } else {
    logger.debug(
      { err: error, requestId, code: mapped.code },
      'Request failed',
    );
  }

  const body: {
    error: {
      code: string;
      message: string;
      requestId: string;
      details?: unknown;
    };
  } = {
    error: {
      code: mapped.code,
      message: mapped.message,
      requestId,
    },
  };

  if (mapped.details !== undefined) {
    body.error.details = mapped.details;
  }

  res.status(mapped.statusCode).json(body);
};
