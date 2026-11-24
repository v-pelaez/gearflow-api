import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { ApiHeader, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { IDEMPOTENCY_KEY_HEADER } from './constants';
import { IdempotencyInterceptor } from './idempotency.interceptor';

/** Makes a POST handler replay-safe when the client sends an Idempotency-Key header. */
export const Idempotent = () =>
  applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required: false,
      description:
        'Optional client-generated key (1-255 chars), scoped per user and valid for 24 h. ' +
        'Retrying with the same key and body replays the stored response with the header ' +
        '`Idempotent-Replayed: true` instead of creating a second order.',
    }),
    ApiUnprocessableEntityResponse({
      description: 'The Idempotency-Key was already used with a different request body',
    }),
  );
