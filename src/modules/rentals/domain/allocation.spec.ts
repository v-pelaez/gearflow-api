import {
  computeShortages,
  retryOnExclusionViolation,
  sortBestFit,
  totalsByModel,
} from './allocation';
import { PG_EXCLUSION_VIOLATION } from '../../../common/filters/postgres-error';

const c = (id: string, serialNumber: string, lastBookingEnd: string | null) => ({
  id,
  serialNumber,
  lastBookingEnd,
});

describe('sortBestFit', () => {
  it('puts the closest previous booking end first and never-booked units last', () => {
    const sorted = sortBestFit([
      c('never', 'A-1', null),
      c('old', 'A-2', '2026-01-05'),
      c('recent', 'A-3', '2026-02-20'),
    ]);
    expect(sorted.map((u) => u.id)).toEqual(['recent', 'old', 'never']);
  });

  it('breaks ties by serial number', () => {
    const sorted = sortBestFit([
      c('b', 'SN-2', '2026-02-20'),
      c('a', 'SN-1', '2026-02-20'),
      c('n2', 'SN-4', null),
      c('n1', 'SN-3', null),
    ]);
    expect(sorted.map((u) => u.id)).toEqual(['a', 'b', 'n1', 'n2']);
  });

  it('does not mutate its input', () => {
    const input = [c('x', 'S2', null), c('y', 'S1', null)];
    sortBestFit(input);
    expect(input.map((u) => u.id)).toEqual(['x', 'y']);
  });
});

describe('computeShortages', () => {
  it('reports every model with fewer units than requested', () => {
    const shortages = computeShortages(
      new Map([
        ['m1', 3],
        ['m2', 1],
        ['m3', 2],
      ]),
      new Map([
        ['m1', 1],
        ['m2', 1],
      ]),
    );
    expect(shortages).toEqual([
      { modelId: 'm1', requested: 3, available: 1 },
      { modelId: 'm3', requested: 2, available: 0 },
    ]);
  });

  it('returns nothing when everything is covered', () => {
    expect(computeShortages(new Map([['m1', 2]]), new Map([['m1', 5]]))).toEqual([]);
  });
});

describe('totalsByModel', () => {
  it('sums repeated models', () => {
    const totals = totalsByModel([
      { modelId: 'm1', quantity: 1 },
      { modelId: 'm2', quantity: 2 },
      { modelId: 'm1', quantity: 2 },
    ]);
    expect(Object.fromEntries(totals)).toEqual({ m1: 3, m2: 2 });
  });
});

describe('retryOnExclusionViolation', () => {
  const violation = Object.assign(new Error('conflict'), { code: PG_EXCLUSION_VIOLATION });

  it('retries once on 23P01 and returns the second result', async () => {
    const work = vi.fn().mockRejectedValueOnce(violation).mockResolvedValueOnce('ok');
    await expect(retryOnExclusionViolation(work)).resolves.toBe('ok');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('gives up after a second 23P01', async () => {
    const work = vi.fn().mockRejectedValue(violation);
    await expect(retryOnExclusionViolation(work)).rejects.toBe(violation);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const boom = new Error('boom');
    const work = vi.fn().mockRejectedValue(boom);
    await expect(retryOnExclusionViolation(work)).rejects.toBe(boom);
    expect(work).toHaveBeenCalledTimes(1);
  });
});
