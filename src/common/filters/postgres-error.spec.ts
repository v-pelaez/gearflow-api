import { extractPrismaCode, extractSqlState, mapDatabaseError } from './postgres-error';

const adapterError = (originalCode: string): Record<string, unknown> => ({
  code: 'P2010',
  meta: {
    driverAdapterError: { name: 'DriverAdapterError', cause: { kind: 'postgres', originalCode } },
  },
});

describe('extractSqlState', () => {
  it('finds originalCode nested in meta.driverAdapterError.cause', () => {
    expect(extractSqlState(adapterError('23P01'))).toBe('23P01');
  });

  it('finds originalCode behind a cause chain', () => {
    expect(extractSqlState({ cause: { cause: { originalCode: '23505' } } })).toBe('23505');
  });

  it('reads the code of a raw driver error', () => {
    expect(extractSqlState({ code: '23514' })).toBe('23514');
  });

  it('does not mistake a Prisma code for a SQLSTATE', () => {
    expect(extractSqlState({ code: 'P2002' })).toBeUndefined();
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
    expect(extractPrismaCode({ code: 'P2025' })).toBe('P2025');
    expect(extractPrismaCode({ code: '23505' })).toBeUndefined();
  });
});

describe('mapDatabaseError', () => {
  it.each([
    [adapterError('23P01'), 409, 'The equipment unit is already booked for an overlapping period'],
    [adapterError('23505'), 409, undefined],
    [{ code: 'P2002' }, 409, undefined],
    [{ code: 'P2025' }, 404, undefined],
    [adapterError('23514'), 400, undefined],
    [{ code: '23514' }, 400, undefined],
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
