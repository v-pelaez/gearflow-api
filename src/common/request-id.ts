import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'x-request-id';

// Printable ASCII only, so an id can never smuggle control characters into logs or headers.
const VALID_REQUEST_ID = /^[\x21-\x7e]{1,128}$/;

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && VALID_REQUEST_ID.test(value);
}

/** Reuses a well-formed incoming id so traces can span services; otherwise mints a UUID. */
export function resolveRequestId(incoming: unknown): string {
  return isValidRequestId(incoming) ? incoming : randomUUID();
}
