// Plain numbers: @nestjs/common is ESM-only and this module is unit-tested under CJS Jest.
const HttpStatus = { BAD_REQUEST: 400, NOT_FOUND: 404, CONFLICT: 409 } as const;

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

  if (sqlState === '23P01') {
    return {
      status: HttpStatus.CONFLICT,
      message: 'The equipment unit is already booked for an overlapping period',
    };
  }
  if (sqlState === '23505' || prismaCode === 'P2002') {
    return {
      status: HttpStatus.CONFLICT,
      message: 'A resource with these unique values already exists',
    };
  }
  if (prismaCode === 'P2025') {
    return { status: HttpStatus.NOT_FOUND, message: 'Resource not found' };
  }
  if (sqlState === '23514') {
    return {
      status: HttpStatus.BAD_REQUEST,
      message: 'The data violates a database check constraint',
    };
  }
  return undefined;
}
