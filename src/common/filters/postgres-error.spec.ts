import {
  PG_CHECK_VIOLATION,
  PG_EXCLUSION_VIOLATION,
  PG_UNIQUE_VIOLATION,
  PRISMA_RECORD_NOT_FOUND,
  PRISMA_UNIQUE_VIOLATION,
  extractPrismaCode,
  extractSqlState,
  mapDatabaseError,
} from './postgres-error';

// Prisma's "raw query failed" wrapper: deliberately not a mapped code, it only carries the SQLSTATE.
const PRISMA_RAW_QUERY_FAILED = 'P2010';

const adapterError = (originalCode: string): Record<string, unknown> => ({
  code: PRISMA_RAW_QUERY_FAILED,
  meta: {
    driverAdapterError: { name: 'DriverAdapterError', cause: { kind: 'postgres', originalCode } },
  },
});

describe('extractSqlState', () => {
  it('finds originalCode nested in meta.driverAdapterError.cause', () => {
    expect(extractSqlState(adapterError(PG_EXCLUSION_VIOLATION))).toBe(PG_EXCLUSION_VIOLATION);
  });

  it('finds originalCode behind a cause chain', () => {
    expect(extractSqlState({ cause: { cause: { originalCode: PG_UNIQUE_VIOLATION } } })).toBe(
      PG_UNIQUE_VIOLATION,
    );
  });

  it('reads the code of a raw driver error', () => {
    expect(extractSqlState({ code: PG_CHECK_VIOLATION })).toBe(PG_CHECK_VIOLATION);
  });

  it('does not mistake a Prisma code for a SQLSTATE', () => {
    expect(extractSqlState({ code: PRISMA_UNIQUE_VIOLATION })).toBeUndefined();
  });

  it('survives cycles and non-objects', () => {
    const loop: Record<string, unknown> = {};
    loop['cause'] = loop;
    expect(extractSqlState(loop)).toBeUndefined();
    expect(extractSqlState('boom')).toBeUndefined();
    expect(extractSqlState(null)).toBeUndefined();
  });
});

describe('extractPrismaCode', () => {
  it('returns P-codes only', () => {
    expect(extractPrismaCode({ code: PRISMA_RECORD_NOT_FOUND })).toBe(PRISMA_RECORD_NOT_FOUND);
    expect(extractPrismaCode({ code: PG_UNIQUE_VIOLATION })).toBeUndefined();
  });
});

describe('mapDatabaseError', () => {
  it.each([
    [
      adapterError(PG_EXCLUSION_VIOLATION),
      409,
      'The equipment unit is already booked for an overlapping period',
    ],
    [adapterError(PG_UNIQUE_VIOLATION), 409, undefined],
    [{ code: PRISMA_UNIQUE_VIOLATION }, 409, undefined],
    [{ code: PRISMA_RECORD_NOT_FOUND }, 404, undefined],
    [adapterError(PG_CHECK_VIOLATION), 400, undefined],
    [{ code: PG_CHECK_VIOLATION }, 400, undefined],
  ])('maps %j to %i', (error, status, message) => {
    const mapped = mapDatabaseError(error);
    expect(mapped?.status).toBe(status);
    if (message) expect(mapped?.message).toBe(message);
  });

  it('returns undefined for unknown errors', () => {
    expect(mapDatabaseError(new Error('x'))).toBeUndefined();
    expect(mapDatabaseError(adapterError('40001'))).toBeUndefined();
  });
});
