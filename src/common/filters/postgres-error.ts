import { HttpStatus } from '@nestjs/common';

// Two code families reach us. `P####` codes are Prisma's own request errors; the five-character
// SQLSTATEs are PostgreSQL's standard codes, surfaced through the driver adapter. Naming them keeps
// the mapping below readable without knowing either catalogue.
// https://www.prisma.io/docs/orm/reference/error-reference
// https://www.postgresql.org/docs/current/errcodes-appendix.html
export const PRISMA_UNIQUE_VIOLATION = 'P2002';
export const PRISMA_RECORD_NOT_FOUND = 'P2025';
export const PG_EXCLUSION_VIOLATION = '23P01';
export const PG_UNIQUE_VIOLATION = '23505';
export const PG_CHECK_VIOLATION = '23514';

export interface MappedDatabaseError {
  status: number;
  message: string;
}

const MAX_DEPTH = 8;
const SQLSTATE = /^[0-9A-Z]{5}$/;
const PRISMA_CODE = /^P\d{4}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Walks `cause` and `meta` (the driver adapter nests the SQLSTATE as `originalCode`
 * under `meta.driverAdapterError.cause`) and returns the first SQLSTATE found.
 */
export function extractSqlState(error: unknown, depth = 0): string | undefined {
  if (depth > MAX_DEPTH || !isRecord(error)) return undefined;

  const original = error['originalCode'];
  if (typeof original === 'string' && SQLSTATE.test(original)) return original;

  // Raw `pg` errors expose the SQLSTATE as `code`; Prisma's own P-codes are not SQLSTATEs.
  const code = error['code'];
  if (typeof code === 'string' && SQLSTATE.test(code) && !PRISMA_CODE.test(code)) return code;

  for (const key of ['cause', 'meta', 'driverAdapterError'] as const) {
    const found = extractSqlState(error[key], depth + 1);
    if (found) return found;
  }
  return undefined;
}

/** Returns the Prisma error code (e.g. P2002) when the error is a Prisma request error. */
export function extractPrismaCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error['code'];
  return typeof code === 'string' && PRISMA_CODE.test(code) ? code : undefined;
}

/** Maps a database failure to an HTTP outcome, or undefined when it is not one we translate. */
export function mapDatabaseError(error: unknown): MappedDatabaseError | undefined {
  const prismaCode = extractPrismaCode(error);
  const sqlState = extractSqlState(error);

  if (sqlState === PG_EXCLUSION_VIOLATION) {
    return {
      status: HttpStatus.CONFLICT,
      message: 'The equipment unit is already booked for an overlapping period',
    };
  }
  if (sqlState === PG_UNIQUE_VIOLATION || prismaCode === PRISMA_UNIQUE_VIOLATION) {
    return {
      status: HttpStatus.CONFLICT,
      message: 'A resource with these unique values already exists',
    };
  }
  if (prismaCode === PRISMA_RECORD_NOT_FOUND) {
    return { status: HttpStatus.NOT_FOUND, message: 'Resource not found' };
  }
  if (sqlState === PG_CHECK_VIOLATION) {
    return {
      status: HttpStatus.BAD_REQUEST,
      message: 'The data violates a database check constraint',
    };
  }
  return undefined;
}
