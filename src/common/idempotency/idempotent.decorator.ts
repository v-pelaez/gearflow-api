import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import { ApiBadRequestResponse, ApiHeader, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { IDEMPOTENCY_KEY_HEADER, IDEMPOTENCY_REQUIRED_KEY } from './constants';
import { IdempotencyInterceptor } from './idempotency.interceptor';

/**
 * Makes a POST handler replay-safe when the client sends an Idempotency-Key header.
 * With `required`, a request without the header is rejected with 400.
 */
export const Idempotent = (options: { required?: boolean } = {}) => {
  const required = options.required ?? false;
  return applyDecorators(
    SetMetadata(IDEMPOTENCY_REQUIRED_KEY, required),
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required,
      description:
        `${required ? 'Required' : 'Optional'} client-generated key (1-255 chars), scoped per user and valid for 24 h. ` +
        'Retrying with the same key and body replays the stored response with the header ' +
        '`Idempotent-Replayed: true` instead of creating a second order.',
    }),
    ...(required
      ? [ApiBadRequestResponse({ description: 'Idempotency-Key header missing or invalid' })]
      : []),
    ApiUnprocessableEntityResponse({
      description: 'The Idempotency-Key was already used with a different request body',
    }),
  );
};
